const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

process.env.JWT_SECRET = "test-jwt-secret-with-more-than-thirty-two-characters";

const app = require("../src/app");
const Event = require("../src/models/Event");
const EventJudgeAssignment = require("../src/models/EventJudgeAssignment");
const FestivalSettings = require("../src/models/FestivalSettings");
const User = require("../src/models/User");
const authService = require("../src/services/authService");
const festivalLifecycleService = require("../src/services/festivalLifecycleService");
const eventCancellationService = require("../src/services/eventCancellationService");
const { startOfKarachiDay } = require("../src/utils/festivalTime");

const originalTransaction = mongoose.connection.transaction;
const originalAdvanceFestivalClock =
  festivalLifecycleService.advanceFestivalClock;
const originalCancelEvent = eventCancellationService.cancelEvent;
const originals = {
  eventCountDocuments: Event.countDocuments,
  eventCreate: Event.create,
  eventDeleteOne: Event.deleteOne,
  eventExists: Event.exists,
  eventFind: Event.find,
  eventFindById: Event.findById,
  assignmentExists: EventJudgeAssignment.exists,
  settingsFindOne: FestivalSettings.findOne,
  settingsFindOneAndUpdate: FestivalSettings.findOneAndUpdate,
  userFindById: User.findById,
};
const records = [];
const activeJudgeAssignments = [];
const accounts = [];
const festivalStartDate = "2027-06-30";
const firstFestivalDay = startOfKarachiDay(festivalStartDate);
const festivalClock = new Date(
  firstFestivalDay.getTime() - 7 * 24 * 60 * 60 * 1000 + 12 * 60 * 60 * 1000,
);
const settings = new FestivalSettings({
  festivalName: "Integration Festival",
  currency: "PKR",
  festivalStartDate,
  festivalEndDate: "2027-07-02",
  festivalClock,
});
let server;
let baseUrl;
let organizer;
let otherOrganizer;
let participant;
let judge;
let admin;

function toMillis(value) {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

function sameValue(left, right) {
  if (left === right) return true;
  if (left == null || right == null) return left == null && right == null;
  return String(left) === String(right);
}

function matches(document, query = {}) {
  for (const [field, expected] of Object.entries(query)) {
    if (field === "$and") {
      if (!expected.every((condition) => matches(document, condition))) return false;
      continue;
    }
    if (field === "$or") {
      if (!expected.some((condition) => matches(document, condition))) return false;
      continue;
    }

    const actual = document[field];
    if (
      expected &&
      typeof expected === "object" &&
      !(expected instanceof Date) &&
      !mongoose.isValidObjectId(expected) &&
      Object.keys(expected).some((key) => key.startsWith("$"))
    ) {
      for (const [operator, operand] of Object.entries(expected)) {
        if (operator === "$regex") {
          const expression = new RegExp(operand, expected.$options || "");
          if (!expression.test(String(actual || ""))) return false;
        } else if (operator === "$options") {
          continue;
        } else if (operator === "$gt" && !(toMillis(actual) > toMillis(operand))) {
          return false;
        } else if (operator === "$gte" && !(toMillis(actual) >= toMillis(operand))) {
          return false;
        } else if (operator === "$lt" && !(toMillis(actual) < toMillis(operand))) {
          return false;
        } else if (operator === "$lte" && !(toMillis(actual) <= toMillis(operand))) {
          return false;
        } else if (operator === "$ne" && sameValue(actual, operand)) {
          return false;
        }
      }
    } else if (!sameValue(actual, expected)) {
      return false;
    }
  }
  return true;
}

function compareDocuments(left, right, sort) {
  for (const [field, direction] of Object.entries(sort || {})) {
    const leftValue = left[field];
    const rightValue = right[field];
    if (sameValue(leftValue, rightValue)) continue;
    if (leftValue == null) return -1 * direction;
    if (rightValue == null) return direction;
    return (leftValue < rightValue ? -1 : 1) * direction;
  }
  return 0;
}

function makeEventQuery(resolve) {
  const options = { skip: 0, limit: Infinity, sort: null };
  const query = {
    session() {
      return query;
    },
    populate() {
      return query;
    },
    select() {
      return query;
    },
    sort(sort) {
      options.sort = sort;
      return query;
    },
    skip(skip) {
      options.skip = skip;
      return query;
    },
    limit(limit) {
      options.limit = limit;
      return query;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve()
        .then(resolve)
        .then((result) => {
          if (Array.isArray(result)) {
            if (options.sort) result.sort((a, b) => compareDocuments(a, b, options.sort));
            return result.slice(options.skip, options.skip + options.limit);
          }
          return result;
        })
        .then(onFulfilled, onRejected);
    },
  };
  return query;
}

function makeEvent({
  eventCode,
  title,
  startsAt,
  endsAt,
  createdBy,
  status = "draft",
  format = "Workshop",
  feePkr = 0,
}) {
  const event = new Event({
    eventCode,
    title,
    description: `${title} description`,
    format,
    startsAt,
    endsAt,
    venue: "Main Hall",
    capacity: 10,
    feePkr,
    status,
    createdBy,
    festival: settings.id,
  });
  event.createdAt = new Date("2027-01-01T00:00:00.000Z");
  event.updatedAt = event.createdAt;
  event.save = async function saveEvent() {
    await event.validate();
    if (!records.some((record) => record.id === event.id)) records.push(event);
    return event;
  };
  event.deleteOne = async function deleteEvent() {
    const index = records.findIndex((record) => record.id === event.id);
    if (index >= 0) records.splice(index, 1);
    return event;
  };
  return event;
}

function eventCode(number) {
  return `EVT${number.toString(16).toUpperCase().padStart(10, "0")}`;
}

function createSeedEvents() {
  const minute = 60 * 1000;
  records.push(
    makeEvent({
      eventCode: eventCode(1),
      title: "Finished Workshop",
      startsAt: new Date(festivalClock.getTime() - 90 * minute),
      endsAt: new Date(festivalClock.getTime() - 30 * minute),
      createdBy: organizer.id,
      status: "published",
    }),
    makeEvent({
      eventCode: eventCode(2),
      title: "Live Workshop",
      startsAt: new Date(festivalClock.getTime() - 30 * minute),
      endsAt: new Date(festivalClock.getTime() + 30 * minute),
      createdBy: organizer.id,
      status: "published",
    }),
    makeEvent({
      eventCode: eventCode(3),
      title: "Tie Workshop",
      startsAt: new Date(festivalClock.getTime() + 120 * minute),
      endsAt: new Date(festivalClock.getTime() + 180 * minute),
      createdBy: organizer.id,
      feePkr: 300,
      status: "published",
    }),
    makeEvent({
      eventCode: eventCode(4),
      title: "Tie Competition",
      startsAt: new Date(festivalClock.getTime() + 120 * minute),
      endsAt: new Date(festivalClock.getTime() + 180 * minute),
      createdBy: organizer.id,
      format: "Competition",
      feePkr: 900,
      status: "published",
    }),
    ...Array.from({ length: 6 }, (_value, index) =>
      makeEvent({
        eventCode: eventCode(index + 5),
        title: `Upcoming Event ${index + 1}`,
        startsAt: new Date(festivalClock.getTime() + (180 + index * 60) * minute),
        endsAt: new Date(festivalClock.getTime() + (240 + index * 60) * minute),
        createdBy: organizer.id,
        format: index % 2 ? "Competition" : "Workshop",
        feePkr: index * 100,
        status: "published",
      }),
    ),
    makeEvent({
      eventCode: eventCode(20),
      title: "Draft Event",
      startsAt: new Date(festivalClock.getTime() + 20 * 60 * minute),
      endsAt: new Date(festivalClock.getTime() + 21 * 60 * minute),
      createdBy: organizer.id,
      status: "draft",
    }),
  );
}

function tokenHeaders(user) {
  return { authorization: `Bearer ${authService.createToken(user)}` };
}

async function request(path, { user, method = "GET", body } = {}) {
  const headers = { ...(user ? tokenHeaders(user) : {}) };
  if (body !== undefined) headers["content-type"] = "application/json";
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function createEvent(user, title, startsAt, endsAt, format = "Workshop") {
  const response = await request("/api/events", {
    user,
    method: "POST",
    body: {
      title,
      description: `${title} description`,
      format,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      venue: "Main Hall",
      capacity: 10,
      feePkr: 0,
    },
  });
  return { response, body: await response.json() };
}

test.before(async () => {
  organizer = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Organizer One",
    email: "organizer@example.test",
    password: "organizer-password",
    role: "organizer",
  });
  otherOrganizer = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Organizer Two",
    email: "other-organizer@example.test",
    password: "organizer-password",
    role: "organizer",
  });
  participant = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Festival Participant",
    email: "participant@example.test",
    password: "participant-password",
    role: "participant",
  });
  judge = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Festival Judge",
    email: "judge@example.test",
    password: "judge-password",
    role: "judge",
  });
  admin = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Festival Admin",
    email: "admin@example.test",
    password: "admin-password",
    role: "admin",
  });
  accounts.push(organizer, otherOrganizer, participant, judge, admin);
  settings.save = async () => settings;
  mongoose.connection.transaction = (operation) =>
    operation({ inTransaction: () => true });
  festivalLifecycleService.advanceFestivalClock = async (
    _previousClock,
    nextClock,
  ) => {
    settings.festivalClock = nextClock;
    return settings;
  };
  FestivalSettings.findOne = () =>
    makeUserQuery(() => settings);
  createSeedEvents();

  User.findById = (id) =>
    makeUserQuery(() => accounts.find((account) => account.id === String(id)) || null);
  FestivalSettings.findOneAndUpdate = async (filter, update) => {
    if (update.$setOnInsert) return settings;
    if (
      filter.festivalClock &&
      new Date(filter.festivalClock).getTime() !== settings.festivalClock.getTime()
    ) {
      return null;
    }
    if (filter.datesLockedAt === null && settings.datesLockedAt) return null;
    settings.set(update.$set || {});
    if (update.$inc?.registrationLockVersion) {
      settings.registrationLockVersion =
        (settings.registrationLockVersion || 0) +
        update.$inc.registrationLockVersion;
    }
    await settings.validate();
    return settings;
  };
  Event.find = (query) =>
    makeEventQuery(() => records.filter((record) => matches(record, query)));
  Event.findById = (id) =>
    makeEventQuery(() => records.find((record) => record.id === String(id)) || null);
  Event.countDocuments = async (query) =>
    records.filter((record) => matches(record, query)).length;
  Event.exists = async (query) =>
    records.find((record) => matches(record, query))?._id || null;
  Event.create = async (values) => {
    const event = makeEvent(values);
    await event.save();
    return event;
  };
  Event.deleteOne = async (filter) => {
    const index = records.findIndex((record) => matches(record, filter));
    if (index < 0) return { deletedCount: 0 };
    records.splice(index, 1);
    return { deletedCount: 1 };
  };
  EventJudgeAssignment.exists = async (filter) =>
    activeJudgeAssignments.find(
      (assignment) =>
        sameValue(assignment.event, filter.event) &&
        assignment.state === filter.state,
    )
      ? { _id: new mongoose.Types.ObjectId() }
      : null;

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  Event.countDocuments = originals.eventCountDocuments;
  Event.create = originals.eventCreate;
  Event.deleteOne = originals.eventDeleteOne;
  Event.exists = originals.eventExists;
  Event.find = originals.eventFind;
  Event.findById = originals.eventFindById;
  EventJudgeAssignment.exists = originals.assignmentExists;
  FestivalSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
  FestivalSettings.findOne = originals.settingsFindOne;
  User.findById = originals.userFindById;
  festivalLifecycleService.advanceFestivalClock =
    originalAdvanceFestivalClock;
  eventCancellationService.cancelEvent = originalCancelEvent;
  mongoose.connection.transaction = originalTransaction;
});

function makeUserQuery(resolve) {
  const query = {
    session() {
      return query;
    },
    populate() {
      return query;
    },
    select() {
      return query;
    },
    sort() {
      return query;
    },
    skip() {
      return query;
    },
    limit() {
      return query;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve().then(resolve).then(onFulfilled, onRejected);
    },
  };
  return query;
}

test("event API supports search, state/format filters, stable sorting, and six-item pages", async () => {
  const firstPage = await request("/api/events?state=Upcoming&limit=6");
  assert.equal(firstPage.status, 200);
  const firstPageBody = await firstPage.json();
  assert.equal(firstPageBody.pagination.total, 8);
  assert.equal(firstPageBody.pagination.limit, 6);
  assert.equal(firstPageBody.events.length, 6);
  assert.deepEqual(
    firstPageBody.events.slice(0, 2).map((event) => event.eventCode),
    [eventCode(4), eventCode(3)],
  );

  const secondPage = await request("/api/events?state=Upcoming&limit=6&page=2");
  const secondPageBody = await secondPage.json();
  assert.equal(secondPageBody.events.length, 2);

  const filtered = await request(
    "/api/events?search=Tie&format=Workshop&state=Upcoming",
  );
  const filteredBody = await filtered.json();
  assert.equal(filteredBody.pagination.total, 1);
  assert.equal(filteredBody.events[0].title, "Tie Workshop");

  const feeSort = await request("/api/events?search=Tie&sort=feeDesc");
  const feeSortBody = await feeSort.json();
  assert.deepEqual(
    feeSortBody.events.map((event) => event.title),
    ["Tie Competition", "Tie Workshop"],
  );

  const open = await request("/api/events?state=Open");
  assert.equal((await open.json()).events[0].title, "Live Workshop");
  const closed = await request("/api/events?state=Closed");
  assert.equal((await closed.json()).events[0].title, "Finished Workshop");
  assert.equal((await request("/api/events?sort=bad-field")).status, 400);

  const summary = await request("/api/events/summary");
  assert.equal(summary.status, 200);
  const summaryBody = await summary.json();
  assert.equal(summaryBody.totalPublishedEvents, 10);
  assert.equal(summaryBody.deadlines.length, 3);
  assert.equal(summaryBody.deadlines[0].title, "Live Workshop");
  const codeSearch = await request(`/api/events?search=${eventCode(3)}`);
  assert.equal((await codeSearch.json()).pagination.total, 0);
  const organizerCodeSearch = await request(
    `/api/events?search=${eventCode(3)}`,
    { user: organizer },
  );
  const organizerCodeSearchBody = await organizerCodeSearch.json();
  assert.equal(organizerCodeSearchBody.pagination.total, 1);
  assert.equal(organizerCodeSearchBody.events[0].eventCode, eventCode(3));
});

test("stale cookies do not block public browsing but still fail protected endpoints", async () => {
  const headers = { cookie: "festival_session=invalid-session" };
  const publicEvents = await fetch(`${baseUrl}/api/events`, { headers });
  assert.equal(publicEvents.status, 200);

  const protectedStats = await fetch(`${baseUrl}/api/events/stats`, { headers });
  assert.equal(protectedStats.status, 401);
});

test("organizer catalogue includes published events but not another organizer's drafts", async () => {
  const minute = 60 * 1000;
  const publicEvent = makeEvent({
    eventCode: eventCode(30),
    title: "Other Organizer Published",
    startsAt: new Date(festivalClock.getTime() + 10 * minute),
    endsAt: new Date(festivalClock.getTime() + 20 * minute),
    createdBy: otherOrganizer.id,
    status: "published",
    format: "Competition",
  });
  const privateDraft = makeEvent({
    eventCode: eventCode(31),
    title: "Other Organizer Draft",
    startsAt: new Date(festivalClock.getTime() + 30 * minute),
    endsAt: new Date(festivalClock.getTime() + 40 * minute),
    createdBy: otherOrganizer.id,
    status: "draft",
  });
  records.push(publicEvent, privateDraft);

  try {
    const response = await request("/api/events", { user: organizer });
    const body = await response.json();
    const titles = body.events.map((event) => event.title);
    assert.ok(titles.includes("Other Organizer Published"));
    assert.ok(!titles.includes("Other Organizer Draft"));
  } finally {
    for (const event of [publicEvent, privateDraft]) {
      const index = records.findIndex((record) => record.id === event.id);
      if (index >= 0) records.splice(index, 1);
    }
  }
});

test("event CRUD is owner-scoped and publishing transitions lock dates", async () => {
  const minute = 60 * 1000;
  const startsAt = new Date(festivalClock.getTime() + 40 * 60 * minute);
  const endsAt = new Date(startsAt.getTime() + 60 * minute);
  const { response: created, body } = await createEvent(
    organizer,
    "Owned Workshop",
    startsAt,
    endsAt,
  );
  assert.equal(created.status, 201);
  assert.match(body.event.eventCode, /^EVT[A-F0-9]{10}$/);
  assert.equal(body.event.state, "Draft");

  const updated = await request(`/api/events/${body.event._id}`, {
    user: organizer,
    method: "PATCH",
    body: { title: "Updated Workshop" },
  });

  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).event.title, "Updated Workshop");

  const forbiddenUpdate = await request(`/api/events/${body.event._id}`, {
    user: otherOrganizer,
    method: "PATCH",
    body: { title: "Not yours" },
  });
  assert.equal(forbiddenUpdate.status, 403);
  assert.equal(
    (await request(`/api/events/${body.event._id}`)).status,
    404,
  );
  assert.equal(
    (await request(`/api/events/${body.event._id}`, { user: organizer })).status,
    200,
  );

  const published = await request(`/api/events/${body.event._id}/publish`, {
    user: organizer,
    method: "POST",
    body: {},
  });
  assert.equal(published.status, 200);
  assert.equal((await published.json()).event.status, "published");
  assert.ok(settings.datesLockedAt);

  const unpublish = await request(`/api/events/${body.event._id}/unpublish`, {
    user: organizer,
    method: "POST",
    body: {},
  });
  assert.equal(unpublish.status, 200);
  assert.equal((await unpublish.json()).event.state, "Draft");

  const republish = await request(`/api/events/${body.event._id}/publish`, {
    user: organizer,
    method: "POST",
    body: {},
  });
  assert.equal(republish.status, 200);

  const forbiddenDelete = await request(`/api/events/${body.event._id}`, {
    user: otherOrganizer,
    method: "DELETE",
  });
  assert.equal(forbiddenDelete.status, 403);
  const deleted = await request(`/api/events/${body.event._id}`, {
    user: organizer,
    method: "DELETE",
  });
  assert.equal(deleted.status, 204);
  assert.equal((await request(`/api/events/${body.event._id}`)).status, 404);

  const cancellationTarget = await createEvent(
    organizer,
    "Cancellation Target",
    new Date(festivalClock.getTime() + 50 * 60 * minute),
    new Date(festivalClock.getTime() + 51 * 60 * minute),
    "Competition",
  );
  const cancellationPayload = {
    reason: "Venue became unavailable",
    idempotencyKey: "event-cancel-key-001",
  };
  const organizerCancel = await request(
    `/api/events/${cancellationTarget.body.event._id}/cancel`,
    { user: organizer, method: "POST", body: cancellationPayload },
  );
  assert.equal(organizerCancel.status, 403);

  const cancellationEvent = records.find(
    (event) => event.id === cancellationTarget.body.event._id,
  );
  cancellationEvent.status = "published";
  eventCancellationService.cancelEvent = async (id, input, user) => {
    assert.equal(String(id), String(cancellationEvent._id));
    assert.deepEqual(input, cancellationPayload);
    assert.equal(user.role, "admin");
    cancellationEvent.status = "cancelled";
    cancellationEvent.cancellationRecord = {
      actor: user._id,
      reason: input.reason,
      festivalAt: festivalClock,
      eventCode: cancellationEvent.eventCode,
      title: cancellationEvent.title,
      idempotencyKey: input.idempotencyKey,
    };
    return {
      event: cancellationEvent,
      festivalClock,
      replayed: false,
    };
  };
  const cancelResponse = await request(
    `/api/events/${cancellationTarget.body.event._id}/cancel`,
    { user: admin, method: "POST", body: cancellationPayload },
  );
  assert.equal(cancelResponse.status, 200);
  const cancellationBody = await cancelResponse.json();
  assert.equal(cancellationBody.event.state, "Closed");
  assert.equal(cancellationBody.replayed, false);
  eventCancellationService.cancelEvent = originalCancelEvent;

  const publicCancellation = await request(
    `/api/events/${cancellationTarget.body.event._id}`,
  );
  assert.equal(publicCancellation.status, 200);
  const publicEvent = (await publicCancellation.json()).event;
  assert.equal(publicEvent.cancellationRecord.reason, cancellationPayload.reason);
  assert.equal(publicEvent.cancellationRecord.actor, undefined);
  assert.equal(publicEvent.cancellationRecord.idempotencyKey, undefined);
  const cancellationRetry = await request(
    `/api/events/${cancellationTarget.body.event._id}/cancel`,
    { user: admin, method: "POST", body: cancellationPayload },
  );
  assert.equal(cancellationRetry.status, 200);
  assert.equal((await cancellationRetry.json()).replayed, true);
  const changedCancellationRetry = await request(
    `/api/events/${cancellationTarget.body.event._id}/cancel`,
    {
      user: admin,
      method: "POST",
      body: { ...cancellationPayload, reason: "Changed after cancellation" },
    },
  );
  assert.equal(changedCancellationRetry.status, 409);
  const editCancelled = await request(
    `/api/events/${cancellationTarget.body.event._id}`,
    {
      user: organizer,
      method: "PATCH",
      body: { title: "Reopened event" },
    },
  );
  assert.equal(editCancelled.status, 409);
  const deleteCancelled = await request(
    `/api/events/${cancellationTarget.body.event._id}`,
    { user: organizer, method: "DELETE" },
  );
  assert.equal(deleteCancelled.status, 409);

  const adminCreate = await createEvent(
    admin,
    "Admin Cannot Own Events",
    new Date(festivalClock.getTime() + 60 * 60 * 1000),
    new Date(festivalClock.getTime() + 61 * 60 * 1000),
  );
  assert.equal(adminCreate.response.status, 403);
  const draft = records.find((event) => event.title === "Draft Event");
  assert.equal(
    (await request(`/api/events/${draft.id}`, { user: admin })).status,
    200,
  );
  assert.equal(
    (
      await request(`/api/events/${draft.id}`, {
        user: admin,
        method: "PATCH",
        body: { title: "Admin cannot manage drafts" },
      })
    ).status,
    403,
  );
});

test("events with active judge assignments cannot be deleted", async () => {
  const startsAt = new Date(festivalClock.getTime() + 2 * 60 * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
  const { response, body } = await createEvent(
    organizer,
    "Assigned Competition",
    startsAt,
    endsAt,
    "Competition",
  );
  assert.equal(response.status, 201);
  activeJudgeAssignments.push({
    event: body.event._id,
    state: "active",
  });

  const deleted = await request(`/api/events/${body.event._id}`, {
    user: organizer,
    method: "DELETE",
  });
  assert.equal(deleted.status, 409);
  assert.equal(
    (await request(`/api/events/${body.event._id}`, { user: organizer })).status,
    200,
  );
  activeJudgeAssignments.length = 0;
});

test("scheduled event allocations cannot be deleted or invalidated by edits", async () => {
  const event = makeEvent({
    eventCode: eventCode(90),
    title: "Scheduled History",
    startsAt: new Date("2027-06-01T04:00:00.000Z"),
    endsAt: new Date("2027-06-02T04:00:00.000Z"),
    createdBy: organizer.id,
    status: "draft",
  });
  event.programState = "scheduled";
  event.venueRef = new mongoose.Types.ObjectId();
  event.programDay = "2027-07-01";
  event.sessionStartsAt = new Date("2027-07-01T04:00:00.000Z");
  event.sessionEndsAt = new Date("2027-07-01T05:00:00.000Z");
  event.scheduleVersion = 1;
  records.push(event);

  const capacityChange = await request(`/api/events/${event.id}`, {
    user: organizer,
    method: "PATCH",
    body: { capacity: 12 },
  });
  assert.equal(capacityChange.status, 409);
  const formatChange = await request(`/api/events/${event.id}`, {
    user: organizer,
    method: "PATCH",
    body: { format: "Competition" },
  });
  assert.equal(formatChange.status, 409);
  const legacyVenueChange = await request(`/api/events/${event.id}`, {
    user: organizer,
    method: "PATCH",
    body: { venue: "Another Hall" },
  });
  assert.equal(legacyVenueChange.status, 409);

  const deletion = await request(`/api/events/${event.id}`, {
    user: organizer,
    method: "DELETE",
  });
  assert.equal(deletion.status, 409);
  assert.ok(records.some((record) => record.id === event.id));
});

test("published workshop overlap limits include future events and exempt competitions", async () => {
  const start = new Date(festivalClock.getTime() + 10 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 90 * 60 * 1000);

  for (const title of ["Workshop One", "Workshop Two"]) {
    const { response, body } = await createEvent(
      otherOrganizer,
      title,
      start,
      end,
    );
    assert.equal(response.status, 201);
    const publish = await request(`/api/events/${body.event._id}/publish`, {
      user: otherOrganizer,
      method: "POST",
      body: {},
    });
    assert.equal(publish.status, 200);
  }

  const thirdWorkshop = await createEvent(
    otherOrganizer,
    "Workshop Three",
    start,
    end,
  );
  const rejected = await request(
    `/api/events/${thirdWorkshop.body.event._id}/publish`,
    { user: otherOrganizer, method: "POST", body: {} },
  );
  assert.equal(rejected.status, 409);

  const competition = await createEvent(
    otherOrganizer,
    "Overlapping Competition",
    start,
    end,
    "Competition",
  );
  const accepted = await request(
    `/api/events/${competition.body.event._id}/publish`,
    { user: otherOrganizer, method: "POST", body: {} },
  );
  assert.equal(accepted.status, 200);

  const stats = await request("/api/events/stats", { user: otherOrganizer });
  assert.deepEqual((await stats.json()).stats, {
    draft: 1,
    upcoming: 3,
    open: 0,
    closed: 0,
    total: 4,
  });
  assert.equal(
    (await request("/api/events/stats", { user: participant })).status,
    403,
  );
  assert.equal(
    (await request("/api/events/stats", { user: judge })).status,
    403,
  );
});

test("festival clock changes update event states and locked dates stay immutable", async () => {
  const advance = await request("/api/settings/clock/advance", {
    user: admin,
    method: "POST",
    body: { minutes: 90 },
  });
  assert.equal(advance.status, 200);
  const advancedSettings = (await advance.json()).settings;
  assert.equal(
    new Date(advancedSettings.festivalClock).getTime(),
    festivalClock.getTime() + 90 * 60 * 1000,
  );

  const liveEvent = records.find((event) => event.title === "Live Workshop");
  const details = await request(`/api/events/${liveEvent.id}`);
  assert.equal((await details.json()).event.state, "Closed");

  const beyondFestival = await request("/api/settings/clock/advance", {
    user: admin,
    method: "POST",
    body: { festivalClock: "2030-01-01T12:00:00+05:00" },
  });
  assert.equal(beyondFestival.status, 200);

  const lockedDates = await request("/api/settings", {
    user: admin,
    method: "PATCH",
    body: { festivalStartDate: "2027-07-01" },
  });
  assert.equal(lockedDates.status, 409);
});

test("published events allow only title and description changes after opening", async () => {
  settings.festivalClock = new Date(festivalClock);
  const startsAt = new Date(settings.festivalClock.getTime() + 60 * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
  const { response, body } = await createEvent(
    organizer,
    "Locked After Opening",
    startsAt,
    endsAt,
    "Competition",
  );
  assert.equal(response.status, 201);
  const published = await request(`/api/events/${body.event._id}/publish`, {
    user: organizer,
    method: "POST",
    body: {},
  });
  assert.equal(published.status, 200);

  const advance = await request("/api/settings/clock/advance", {
    user: admin,
    method: "POST",
    body: { festivalClock: startsAt.toISOString() },
  });
  assert.equal(advance.status, 200);

  const titleUpdate = await request(`/api/events/${body.event._id}`, {
    user: organizer,
    method: "PATCH",
    body: { title: "Updated After Opening" },
  });
  assert.equal(titleUpdate.status, 200);
  const descriptionUpdate = await request(`/api/events/${body.event._id}`, {
    user: organizer,
    method: "PATCH",
    body: { description: "Updated public event description" },
  });
  assert.equal(descriptionUpdate.status, 200);
  const feeUpdate = await request(`/api/events/${body.event._id}`, {
    user: organizer,
    method: "PATCH",
    body: { feePkr: 200 },
  });
  assert.equal(feeUpdate.status, 409);
  const unpublish = await request(`/api/events/${body.event._id}/unpublish`, {
    user: organizer,
    method: "POST",
    body: {},
  });
  assert.equal(unpublish.status, 409);
  const deletion = await request(`/api/events/${body.event._id}`, {
    user: organizer,
    method: "DELETE",
  });
  assert.equal(deletion.status, 409);
});
