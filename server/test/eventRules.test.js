const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");
const Event = require("../src/models/Event");
const FestivalSettings = require("../src/models/FestivalSettings");
const eventService = require("../src/services/eventService");
const {
  deriveEventState,
  exceedsConcurrentLimit,
} = require("../src/utils/eventRules");
const { startOfKarachiDay } = require("../src/utils/festivalTime");

const startsAt = new Date("2027-06-30T19:00:00.000Z");
const endsAt = new Date("2027-06-30T20:00:00.000Z");

function validEvent(overrides = {}) {
  return new Event({
    eventCode: "EVTABCDEF0123",
    title: "Opening workshop",
    description: "A sample festival workshop",
    format: "Workshop",
    startsAt,
    endsAt,
    venue: "Main stage",
    capacity: 1,
    feePkr: 0,
    createdBy: new mongoose.Types.ObjectId(),
    festival: new mongoose.Types.ObjectId(),
    ...overrides,
  });
}

test("event schema enforces formats, capacity, fees, and generated code shape", async () => {
  await validEvent().validate();
  await validEvent({ format: "Competition", capacity: 20, feePkr: 6000 }).validate();

  for (const invalid of [
    validEvent({ format: "Concert" }),
    validEvent({ capacity: 0 }),
    validEvent({ capacity: 21 }),
    validEvent({ feePkr: -1 }),
    validEvent({ feePkr: 6001 }),
    validEvent({ feePkr: 1.5 }),
    validEvent({ eventCode: "not-a-code" }),
  ]) {
    await assert.rejects(invalid.validate());
  }
});

test("published events derive Upcoming, Open, and Closed from the festival clock", () => {
  const event = {
    status: "published",
    startsAt: new Date("2027-06-30T19:00:00.000Z"),
    endsAt: new Date("2027-06-30T20:00:00.000Z"),
  };
  assert.equal(
    deriveEventState(event, new Date("2027-06-30T18:59:00.000Z")),
    "Upcoming",
  );
  assert.equal(
    deriveEventState(event, new Date("2027-06-30T19:00:00.000Z")),
    "Open",
  );
  assert.equal(
    deriveEventState(event, new Date("2027-06-30T20:00:00.000Z")),
    "Closed",
  );
  assert.equal(deriveEventState({ ...event, status: "draft" }, startsAt), "Draft");
  assert.equal(
    deriveEventState({ ...event, status: "cancelled" }, startsAt),
    "Closed",
  );
});

test("workshop overlap limit counts simultaneous intervals and permits back-to-back events", () => {
  const candidate = {
    startsAt: new Date("2027-06-30T19:00:00.000Z"),
    endsAt: new Date("2027-06-30T21:00:00.000Z"),
  };
  const backToBack = [
    {
      startsAt: new Date("2027-06-30T17:00:00.000Z"),
      endsAt: candidate.startsAt,
    },
    {
      startsAt: candidate.endsAt,
      endsAt: new Date("2027-06-30T22:00:00.000Z"),
    },
  ];
  assert.equal(exceedsConcurrentLimit(candidate, backToBack), false);

  const simultaneous = [
    {
      startsAt: new Date("2027-06-30T19:30:00.000Z"),
      endsAt: new Date("2027-06-30T20:30:00.000Z"),
    },
    {
      startsAt: new Date("2027-06-30T20:00:00.000Z"),
      endsAt: new Date("2027-06-30T21:30:00.000Z"),
    },
  ];
  assert.equal(exceedsConcurrentLimit(candidate, simultaneous), true);
});

test("overlap lookup includes all published workshops in the owner's interval", async () => {
  const originalFind = Event.find;
  const ownerId = new mongoose.Types.ObjectId();
  let query;
  Event.find = (filter) => {
    query = filter;
    return {
      select: async () => [
        {
          startsAt: new Date("2027-06-30T19:00:00.000Z"),
          endsAt: new Date("2027-06-30T20:30:00.000Z"),
        },
        {
          startsAt: new Date("2027-06-30T20:00:00.000Z"),
          endsAt: new Date("2027-06-30T21:00:00.000Z"),
        },
      ],
    };
  };

  try {
    await assert.rejects(
      eventService.validateWorkshopOverlap(
        {
          startsAt: new Date("2027-06-30T19:30:00.000Z"),
          endsAt: new Date("2027-06-30T20:30:00.000Z"),
        },
        ownerId,
      ),
      (error) => error.statusCode === 409,
    );
    assert.equal(query.createdBy.toString(), ownerId.toString());
    assert.equal(query.format, "Workshop");
    assert.equal(query.status, "published");
    assert.equal("gte" in query.startsAt, false);
  } finally {
    Event.find = originalFind;
  }
});

test("catalog filters preserve ownership and derive state from the festival clock", () => {
  const ownerId = new mongoose.Types.ObjectId();
  const festivalClock = new Date("2027-06-30T19:00:00.000Z");
  const query = eventService.buildEventQuery({
    user: { id: ownerId.toString(), role: "organizer" },
    search: "robotics",
    format: "Workshop",
    state: "Open",
    festivalClock,
  });

  assert.deepEqual(query.$and[0], {
    $or: [
      { status: "published" },
      { createdBy: ownerId.toString() },
    ],
  });
  assert.deepEqual(query.$and[1], { format: "Workshop" });
  assert.deepEqual(query.$and[2], {
    status: "published",
    startsAt: { $lte: festivalClock },
    endsAt: { $gt: festivalClock },
  });
  assert.equal(query.$and[3].$or[0].title.$regex, "robotics");
});

test("catalog sorting is deterministic with event code as the tie-breaker", () => {
  assert.deepEqual(eventService.resolveEventSort("default"), {});
  assert.deepEqual(eventService.resolveEventSort("closingAsc"), {
    endsAt: 1,
    eventCode: -1,
  });
  assert.deepEqual(eventService.resolveEventSort("feeDesc"), {
    feePkr: -1,
    eventCode: -1,
  });
  assert.throws(
    () => eventService.resolveEventSort("untrusted-field"),
    (error) => error.statusCode === 400,
  );
});

test("event windows may precede the festival but must close before day one", () => {
  const settings = { festivalStartDate: "2030-06-30" };
  eventService.validateEventSchedule(
    new Date("2030-06-20T12:00:00.000Z"),
    new Date("2030-06-20T13:00:00.000Z"),
    settings,
  );
  const firstDay = startOfKarachiDay(settings.festivalStartDate);
  assert.throws(
    () =>
      eventService.validateEventSchedule(
        new Date(firstDay.getTime() - 60 * 60 * 1000),
        firstDay,
        settings,
      ),
    (error) => error.statusCode === 400,
  );
});

test("default catalog ordering groups states, then closing time and descending code", () => {
  const clock = new Date("2030-06-20T12:00:00.000Z");
  const events = [
    { eventCode: "A1", status: "published", startsAt: new Date(clock.getTime() - 1), endsAt: new Date(clock.getTime() + 2) },
    { eventCode: "B1", status: "published", startsAt: new Date(clock.getTime() + 1), endsAt: new Date(clock.getTime() + 3) },
    { eventCode: "A2", status: "published", startsAt: new Date(clock.getTime() + 1), endsAt: new Date(clock.getTime() + 3) },
    { eventCode: "C1", status: "published", startsAt: new Date(clock.getTime() - 2), endsAt: new Date(clock.getTime() - 1) },
  ];
  assert.deepEqual(
    eventService.sortEvents(events, "default", clock).map((event) => event.eventCode),
    ["A1", "B1", "A2", "C1"],
  );
});

test("explicit catalog sorts use descending event codes for equal values", () => {
  const first = {
    eventCode: "A1",
    status: "published",
    startsAt: new Date("2030-06-20T13:00:00.000Z"),
    endsAt: new Date("2030-06-20T14:00:00.000Z"),
    feePkr: 100,
  };
  const second = { ...first, eventCode: "Z1", state: "Closed" };
  assert.deepEqual(
    eventService.sortEvents([first, second], "feeAsc", new Date()).map((event) => event.eventCode),
    ["Z1", "A1"],
  );
  assert.deepEqual(
    eventService.sortEvents([first, second], "closingAsc", new Date()).map((event) => event.eventCode),
    ["Z1", "A1"],
  );
});

test("event statistics count each state within the organizer's ownership scope", async () => {
  const originalCountDocuments = Event.countDocuments;
  const originalFindOneAndUpdate = FestivalSettings.findOneAndUpdate;
  const ownerId = new mongoose.Types.ObjectId();
  const festivalClock = new Date("2027-06-30T19:00:00.000Z");
  const counts = { Draft: 2, Upcoming: 3, Open: 1, Closed: 4 };

  FestivalSettings.findOneAndUpdate = async () => ({ festivalClock });
  Event.countDocuments = async (query) => {
    assert.equal(query.$and[0].createdBy, ownerId.toString());
    const stateQuery = query.$and[1];
    if (stateQuery.status === "draft") return counts.Draft;
    if (stateQuery.startsAt?.$gt) return counts.Upcoming;
    if (stateQuery.startsAt?.$lte) return counts.Open;
    return counts.Closed;
  };

  try {
    assert.deepEqual(
      await eventService.getEventStats({
        id: ownerId.toString(),
        role: "organizer",
      }),
      { draft: 2, upcoming: 3, open: 1, closed: 4, total: 10 },
    );
  } finally {
    Event.countDocuments = originalCountDocuments;
    FestivalSettings.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("organizers cannot update another owner's event", async () => {
  const originalFindById = Event.findById;
  Event.findById = async () => ({
    createdBy: new mongoose.Types.ObjectId(),
    status: "draft",
  });

  try {
    await assert.rejects(
      eventService.updateEvent(
        new mongoose.Types.ObjectId().toString(),
        { title: "Edited title" },
        { id: new mongoose.Types.ObjectId().toString(), role: "organizer" },
      ),
      (error) => error.statusCode === 403,
    );
  } finally {
    Event.findById = originalFindById;
  }
});
