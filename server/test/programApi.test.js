const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

process.env.JWT_SECRET = "test-jwt-secret-with-more-than-thirty-two-characters";

const app = require("../src/app");
const Event = require("../src/models/Event");
const EventEntry = require("../src/models/EventEntry");
const FestivalSettings = require("../src/models/FestivalSettings");
const User = require("../src/models/User");
const Venue = require("../src/models/Venue");
const authService = require("../src/services/authService");

const originals = {
  eventFind: Event.find,
  entryAggregate: EventEntry.aggregate,
  entryFind: EventEntry.find,
  settingsFindOneAndUpdate: FestivalSettings.findOneAndUpdate,
  userFindById: User.findById,
  venueFind: Venue.find,
};
const events = [];
const entries = [];
const venues = [];
const users = [];
const occupancy = new Map();
let settings;
let server;
let baseUrl;
let participant;
let organizer;

function query(resolve) {
  return {
    select() {
      return this;
    },
    populate() {
      return this;
    },
    session() {
      return this;
    },
    sort() {
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve().then(resolve).then(onFulfilled, onRejected);
    },
  };
}

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function makeUser(name, role) {
  const user = new User({
    name,
    email: `${role}-${users.length}@example.test`,
    password: "example-password",
    role,
  });
  users.push(user);
  return user;
}

function makeVenue(code) {
  const venue = new Venue({
    code,
    name: `${code} Hall`,
    seatCount: 80,
  });
  venues.push(venue);
  return venue;
}

function makeEvent(owner, code, overrides = {}) {
  const event = new Event({
    eventCode: code,
    title: `${code} Event`,
    description: `Details for ${code}`,
    format: "Workshop",
    startsAt: new Date("2027-06-20T04:00:00.000Z"),
    endsAt: new Date("2027-06-26T04:00:00.000Z"),
    venue: "Legacy location",
    capacity: 10,
    feePkr: 100,
    status: "published",
    createdBy: owner._id,
    festival: settings._id,
    ...overrides,
  });
  events.push(event);
  return event;
}

function makeEntry(event, user, status = "confirmed") {
  const entry = new EventEntry({
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: event.format,
    entrantType: "individual",
    roster: [{
      participant: user._id,
      name: user.name,
      email: user.email,
      academicDivision: "A",
    }],
    priorityDivision: "A",
    submittedAt: new Date("2027-06-20T04:00:00.000Z"),
    status,
    confirmedAt: status === "confirmed"
      ? new Date("2027-06-20T04:01:00.000Z")
      : null,
  });
  entries.push(entry);
  return entry;
}

test.before(async () => {
  settings = new FestivalSettings({
    festivalName: "Public Program Test",
    festivalStartDate: "2027-06-30",
    festivalEndDate: "2027-07-02",
    festivalClock: new Date("2027-06-25T04:00:00.000Z"),
  });
  participant = makeUser("Participant", "participant");
  organizer = makeUser("Organizer", "organizer");
  const firstVenue = makeVenue("HALL-A");
  const secondVenue = makeVenue("LAB-B");
  const dayOneEvent = makeEvent(organizer, "DAYONE1", {
    programState: "scheduled",
    venueRef: firstVenue._id,
    programDay: "2027-06-30",
    sessionStartsAt: new Date("2027-06-30T04:00:00.000Z"),
    sessionEndsAt: new Date("2027-06-30T05:00:00.000Z"),
    scheduleVersion: 1,
  });
  const dayTwoEvent = makeEvent(organizer, "DAYTWO1", {
    programState: "scheduled",
    venueRef: secondVenue._id,
    programDay: "2027-07-01",
    sessionStartsAt: new Date("2027-07-01T04:00:00.000Z"),
    sessionEndsAt: new Date("2027-07-01T05:00:00.000Z"),
    scheduleVersion: 1,
  });
  const secondDayOneEvent = makeEvent(organizer, "DAYONE2", {
    programState: "scheduled",
    venueRef: firstVenue._id,
    programDay: "2027-06-30",
    sessionStartsAt: new Date("2027-06-30T06:00:00.000Z"),
    sessionEndsAt: new Date("2027-06-30T07:00:00.000Z"),
    scheduleVersion: 1,
  });
  const unscheduledEvent = makeEvent(organizer, "UNSCHED1");
  const cancelledEvent = makeEvent(organizer, "CANCEL01", {
    status: "cancelled",
    cancellationRecord: {
      actor: organizer._id,
      reason: "Venue became unavailable",
      festivalAt: settings.festivalClock,
      eventCode: "CANCEL01",
      title: "CANCEL01 Event",
      idempotencyKey: "event-cancel-idempotency-001",
    },
  });
  makeEntry(dayOneEvent, participant);
  makeEntry(dayTwoEvent, participant, "waitlisted");
  makeEntry(secondDayOneEvent, participant);
  makeEntry(unscheduledEvent, participant);
  occupancy.set(String(dayOneEvent._id), 4);
  occupancy.set(String(dayTwoEvent._id), 2);

  FestivalSettings.findOneAndUpdate = async () => settings;
  Event.find = (filter) =>
    query(() =>
      events.filter((event) => {
        if (filter.festival && !sameId(event.festival, filter.festival)) return false;
        if (filter.status && event.status !== filter.status) return false;
        if (
          filter.$or &&
          !filter.$or.some((condition) => {
            if (condition.status !== event.status) return false;
            return !condition.cancellationRecord || Boolean(event.cancellationRecord);
          })
        ) return false;
        if (
          filter._id?.$in &&
          !filter._id.$in.some((id) => sameId(event._id, id))
        ) return false;
        return true;
      }),
    );
  EventEntry.aggregate = async (pipeline) => {
    const eventIds = pipeline[0].$match.event.$in.map(String);
    return eventIds
      .filter((id) => occupancy.has(id))
      .map((id) => ({
        _id: new mongoose.Types.ObjectId(id),
        confirmedPlaces: occupancy.get(id),
      }));
  };
  EventEntry.find = (filter) =>
    query(() =>
      entries.filter((entry) => {
        if (
          filter.status?.$in &&
          !filter.status.$in.includes(entry.status)
        ) return false;
        if (
          filter["roster.participant"] &&
          !entry.roster.some(({ participant: id }) =>
            sameId(id, filter["roster.participant"]),
          )
        ) return false;
        return true;
      }),
    );
  Venue.find = (filter) =>
    query(() =>
      venues.filter((venue) =>
        filter._id.$in.some((id) => sameId(venue._id, id)),
      ),
    );
  User.findById = (id) =>
    query(() => users.find((user) => sameId(user._id, id)) || null);

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  assert.ok(unscheduledEvent);
  assert.ok(cancelledEvent);
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  Event.find = originals.eventFind;
  EventEntry.aggregate = originals.entryAggregate;
  EventEntry.find = originals.entryFind;
  FestivalSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
  User.findById = originals.userFindById;
  Venue.find = originals.venueFind;
});

async function get(path, user) {
  return fetch(`${baseUrl}${path}`, {
    headers: user
      ? { authorization: `Bearer ${authService.createToken(user)}` }
      : {},
  });
}

test("public program returns three days, authoritative places, and unscheduled events", async () => {
  const response = await get("/api/program");
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.days, ["2027-06-30", "2027-07-01", "2027-07-02"]);
  assert.equal(result.scheduledEvents.length, 3);
  assert.equal(result.unscheduledEvents.length, 1);
  assert.equal(result.unscheduledEvents[0].eventCode, "UNSCHED1");
  assert.equal(result.unscheduledEvents[0].programState, "unscheduled");
  assert.equal(result.scheduledEvents[0].remainingPlaces, 6);
  assert.equal(result.scheduledEvents[0].venueRef.name, "HALL-A Hall");
  assert.equal(result.scheduledEvents[0].registrationStatus, "open");
  assert.equal(result.cancelledEvents.length, 1);
  assert.equal(result.cancelledEvents[0].eventCode, "CANCEL01");
  assert.equal(
    result.cancelledEvents[0].cancellationRecord.reason,
    "Venue became unavailable",
  );
  assert.equal(result.cancelledEvents[0].cancellationRecord.actor, undefined);
  assert.equal(result.cancelledEvents[0].cancellationRecord.idempotencyKey, undefined);
});

test("public program filters scheduled events by day and venue but keeps unscheduled events visible", async () => {
  const secondVenue = venues.find((venue) => venue.code === "LAB-B");
  const response = await get(
    `/api/program?programDay=2027-07-01&venueId=${secondVenue.id}`,
  );
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(
    result.scheduledEvents.map((event) => event.eventCode),
    ["DAYTWO1"],
  );
  assert.equal(result.unscheduledEvents.length, 1);

  const invalidDay = await get("/api/program?programDay=2027-07-03");
  assert.equal(invalidDay.status, 400);
  const invalidVenue = await get("/api/program?venueId=invalid");
  assert.equal(invalidVenue.status, 400);
});

test("participant timetable separates confirmed, waitlisted, and unscheduled entries", async () => {
  const response = await get("/api/entries/me/timetable", participant);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(
    result.confirmedSessions.map((entry) => entry.event.eventCode),
    ["DAYONE1", "DAYONE2"],
  );
  assert.equal(result.confirmedSessions[0].event.venue.code, "HALL-A");
  assert.deepEqual(
    result.waitingListEntries.map((entry) => entry.event.eventCode),
    ["DAYTWO1"],
  );
  assert.deepEqual(
    result.unscheduledCommitments.map((entry) => entry.event.eventCode),
    ["UNSCHED1"],
  );

  const forbidden = await get("/api/entries/me/timetable", organizer);
  assert.equal(forbidden.status, 403);
});

test("timetable reads reflect updated schedule data on subsequent requests", async () => {
  const firstDayEvent = events.find((event) => event.eventCode === "DAYONE1");
  firstDayEvent.sessionStartsAt = new Date("2027-06-30T07:00:00.000Z");
  firstDayEvent.sessionEndsAt = new Date("2027-06-30T08:00:00.000Z");

  const response = await get("/api/entries/me/timetable", participant);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(
    result.confirmedSessions.map((entry) => entry.event.eventCode),
    ["DAYONE2", "DAYONE1"],
  );
  assert.equal(
    result.confirmedSessions[1].event.sessionStartsAt,
    "2027-06-30T07:00:00.000Z",
  );
});
