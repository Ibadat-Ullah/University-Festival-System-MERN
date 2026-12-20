const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

process.env.JWT_SECRET = "test-jwt-secret-with-more-than-thirty-two-characters";

const app = require("../src/app");
const Event = require("../src/models/Event");
const EventEntry = require("../src/models/EventEntry");
const EventJudgeAssignment = require("../src/models/EventJudgeAssignment");
const EventSessionAllocation = require("../src/models/EventSessionAllocation");
const AuditRecord = require("../src/models/AuditRecord");
const FestivalSettings = require("../src/models/FestivalSettings");
const Notification = require("../src/models/Notification");
const User = require("../src/models/User");
const Venue = require("../src/models/Venue");
const authService = require("../src/services/authService");
const waitlistService = require("../src/services/waitlistService");

const originals = {
  eventFind: Event.find,
  eventFindById: Event.findById,
  eventFindOneAndUpdate: Event.findOneAndUpdate,
  eventUpdateOne: Event.updateOne,
  entryFind: EventEntry.find,
  judgeAssignmentFind: EventJudgeAssignment.find,
  allocationCreate: EventSessionAllocation.create,
  allocationFindOne: EventSessionAllocation.findOne,
  auditCreate: AuditRecord.create,
  notificationCreate: Notification.create,
  settingsFindOne: FestivalSettings.findOne,
  settingsFindOneAndUpdate: FestivalSettings.findOneAndUpdate,
  userFind: User.find,
  userFindById: User.findById,
  userUpdateOne: User.updateOne,
  venueFindById: Venue.findById,
  venueFindOneAndUpdate: Venue.findOneAndUpdate,
  settleWaitlistsInSession: waitlistService.settleWaitlistsInSession,
  transaction: mongoose.connection.transaction,
};
EventEntry.find = (filter) =>
  query(() =>
    entries.filter((entry) => {
      if (filter.event?.$in && !filter.event.$in.some((id) => sameId(entry.event, id))) {
        return false;
      }
      if (filter.event && !filter.event.$in && !sameId(entry.event, filter.event)) {
        return false;
      }
      if (filter.status && entry.status !== filter.status) return false;
      if (
        filter["roster.participant"]?.$in &&
        !entry.roster.some(({ participant: id }) =>
          filter["roster.participant"].$in.some((value) => sameId(id, value)),
        )
      ) return false;
      return true;
    }),
  );
EventJudgeAssignment.find = (filter) =>
  query(() =>
    assignments.filter((assignment) => {
      if (filter.event?.$in && !filter.event.$in.some((id) => sameId(assignment.event, id))) {
        return false;
      }
      if (filter.event && !filter.event.$in && !sameId(assignment.event, filter.event)) {
        return false;
      }
      if (
        filter.judge?.$in &&
        !filter.judge.$in.some((id) => sameId(assignment.judge, id))
      ) return false;
      return assignment.state === filter.state;
    }),
  );
const events = [];
const venues = [];
const allocations = [];
const entries = [];
const assignments = [];
const notifications = [];
const audits = [];
const waitlistSettlements = [];
const accounts = [];
let settings;
let server;
let baseUrl;
let organizer;
let otherOrganizer;
let admin;
let participant;
let transactionTail = Promise.resolve();

function query(resolve) {
  return {
    select() {
      return this;
    },
    session() {
      return this;
    },
    populate() {
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve().then(resolve).then(onFulfilled, onRejected);
    },
  };
}

function makeConfirmedEntry(event, member) {
  const entry = {
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    eventCode: event.eventCode,
    status: "confirmed",
    team: null,
    teamName: undefined,
    roster: [{ participant: member._id }],
  };
  entries.push(entry);
  return entry;
}

function makeJudgeAssignment(event, judge) {
  const assignment = {
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    judge: judge._id,
    state: "active",
  };
  assignments.push(assignment);
  return assignment;
}

function makeThreeJudgeAssignments(event, firstJudge = null) {
  const created = [];
  for (let index = 0; index < 3; index += 1) {
    const judge =
      index === 0 && firstJudge
        ? firstJudge
        : makeUser(`Festival Judge ${accounts.length}`, "judge");
    if (!accounts.some((account) => sameId(account, judge))) accounts.push(judge);
    created.push(makeJudgeAssignment(event, judge));
  }
  return created;
}

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function makeUser(name, role) {
  return new User({
    _id: new mongoose.Types.ObjectId(),
    name,
    email: `${role}-${accounts.length}@example.test`,
    password: "example-password",
    role,
  });
}

function makeEvent(owner, overrides = {}) {
  const event = new Event({
    eventCode: `EVT${events.length + 1}`,
    title: `Festival Event ${events.length + 1}`,
    description: "A test festival event",
    format: "Workshop",
    startsAt: new Date("2027-06-10T04:00:00.000Z"),
    endsAt: new Date("2027-06-11T04:00:00.000Z"),
    venue: "Legacy venue label",
    capacity: 10,
    feePkr: 100,
    status: "published",
    createdBy: owner.id,
    festival: settings.id,
    ...overrides,
  });
  events.push(event);
  return event;
}

function makeVenue(code, seatCount, status = "active") {
  const venue = new Venue({
    _id: new mongoose.Types.ObjectId(),
    code,
    name: `${code} Venue`,
    seatCount,
    status,
  });
  venues.push(venue);
  return venue;
}

function snapshotDocument(document) {
  return document.toObject({ depopulate: true });
}

test.before(async () => {
  organizer = makeUser("Event Organizer", "organizer");
  otherOrganizer = makeUser("Other Organizer", "organizer");
  admin = makeUser("Festival Admin", "admin");
  participant = makeUser("Festival Participant", "participant");
  accounts.push(organizer, otherOrganizer, admin, participant);

  settings = new FestivalSettings({
    festivalName: "Allocation Test Festival",
    festivalStartDate: "2027-06-30",
    festivalEndDate: "2027-07-02",
    festivalClock: new Date("2027-06-23T07:00:00.000Z"),
  });

  User.findById = (id) =>
    query(() => accounts.find((account) => sameId(account, id)) || null);
  User.find = (filter) =>
    query(() =>
      accounts.filter(
        (account) =>
          account.role === filter.role &&
          filter._id?.$in?.some((id) => sameId(account, id)),
      ),
    );
  FestivalSettings.findOne = () => query(() => settings);
  FestivalSettings.findOneAndUpdate = async (filter, update) => {
    if (
      sameId(settings, filter._id) &&
      settings.festivalStartDate === filter.festivalStartDate &&
      settings.festivalEndDate === filter.festivalEndDate &&
      settings.festivalClock.getTime() === new Date(filter.festivalClock).getTime()
    ) {
      settings.registrationLockVersion += update.$inc.registrationLockVersion;
      return settings;
    }
    return null;
  };
  Event.findById = (id) =>
    query(() => events.find((event) => sameId(event, id)) || null);
  Event.find = (filter) =>
    query(() =>
      events.filter((event) => {
        if (filter._id?.$ne && sameId(event, filter._id.$ne)) return false;
        if (
          filter._id?.$in &&
          !filter._id.$in.some((id) => sameId(event, id))
        ) return false;
        if (filter.venueRef && !sameId(event.venueRef, filter.venueRef)) return false;
        if (filter.programState && event.programState !== filter.programState) return false;
        if (filter.status?.$ne === event.status) return false;
        if (filter.programDay && event.programDay !== filter.programDay) return false;
        if (
          filter.sessionStartsAt?.$lt &&
          !(event.sessionStartsAt < filter.sessionStartsAt.$lt)
        ) return false;
        if (
          filter.sessionEndsAt?.$gt &&
          !(event.sessionEndsAt > filter.sessionEndsAt.$gt)
        ) return false;
        if (
          filter.venueRef ||
          filter.programState ||
          filter.programDay ||
          filter.sessionStartsAt
        ) return true;
        return (
          event.programState === "scheduled" &&
          event.status !== "cancelled"
        );
      }),
    );
  Event.updateOne = async (filter, update) => {
    const event = events.find(
      (record) =>
        sameId(record, filter._id) &&
        sameId(record.createdBy, filter.createdBy) &&
        record.scheduleVersion === filter.scheduleVersion &&
        record.status === filter.status,
    );
    if (!event) return { matchedCount: 0 };
    event.registrationLockVersion =
      (event.registrationLockVersion || 0) +
      update.$inc.registrationLockVersion;
    return { matchedCount: 1 };
  };
  Event.findOneAndUpdate = async (filter, update) => {
    const event = events.find(
      (record) =>
        sameId(record, filter._id) &&
        sameId(record.createdBy, filter.createdBy) &&
        record.scheduleVersion === filter.scheduleVersion,
    );
    if (!event) return null;
    event.set(update.$set);
    event.scheduleVersion += update.$inc.scheduleVersion;
    await event.validate();
    return event;
  };
  Venue.findById = (id) =>
    query(() => venues.find((venue) => sameId(venue, id)) || null);
  Venue.findOneAndUpdate = async (filter, update) => {
    const venue = venues.find(
      (record) =>
        sameId(record, filter._id) &&
        record.allocationLockVersion === filter.allocationLockVersion,
    );
    if (!venue) return null;
    venue.allocationLockVersion += update.$inc.allocationLockVersion;
    return venue;
  };
  EventSessionAllocation.create = async (values) => {
    const created = [];
    for (const value of values) {
      const allocation = new EventSessionAllocation(value);
      await allocation.validate();
      allocations.push(allocation);
      created.push(allocation);
    }
    return created;
  };
  EventSessionAllocation.findOne = (filter) =>
    query(() =>
      allocations.find(
        (allocation) =>
          sameId(allocation.event, filter.event) &&
          allocation.version === filter.version,
      ) || null,
    );
  AuditRecord.create = async (values) => {
    const created = [];
    for (const value of values) {
      const record = new AuditRecord(value);
      await record.validate();
      audits.push(record);
      created.push(record);
    }
    return created;
  };
  Notification.create = async (values) => {
    notifications.push(...values);
    return values;
  };
  User.updateOne = async (filter, update) => {
    const user = accounts.find(
      (record) =>
        sameId(record, filter._id) &&
        (!filter.role || record.role === filter.role),
    );
    if (!user) return { matchedCount: 0 };
    user.registrationLockVersion =
      (user.registrationLockVersion || 0) +
      update.$inc.registrationLockVersion;
    return { matchedCount: 1 };
  };
  waitlistService.settleWaitlistsInSession = async (session) => {
    waitlistSettlements.push(session);
    return { promoted: 0, promotedEntryIds: [] };
  };
  mongoose.connection.transaction = async (operation) => {
    let releaseTurn;
    const turn = new Promise((resolve) => {
      releaseTurn = resolve;
    });
    const previousTurn = transactionTail;
    transactionTail = previousTurn.then(() => turn);
    await previousTurn;

    const eventSnapshots = events.map((event) => [event, snapshotDocument(event)]);
    const venueVersions = venues.map((venue) => [
      venue,
      venue.allocationLockVersion,
    ]);
    const userVersions = accounts.map((user) => [
      user,
      user.registrationLockVersion,
    ]);
    const settingsVersion = settings.registrationLockVersion;
    const allocationCount = allocations.length;
    const auditCount = audits.length;
    const notificationCount = notifications.length;
    try {
      return await operation({ mocked: true });
    } catch (error) {
      for (const [event, values] of eventSnapshots) event.set(values);
      for (const [venue, version] of venueVersions) {
        venue.allocationLockVersion = version;
      }
      for (const [user, version] of userVersions) {
        user.registrationLockVersion = version;
      }
      settings.registrationLockVersion = settingsVersion;
      allocations.splice(allocationCount);
      audits.splice(auditCount);
      notifications.splice(notificationCount);
      throw error;
    } finally {
      releaseTurn();
    }
  };

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  Event.find = originals.eventFind;
  Event.findById = originals.eventFindById;
  Event.findOneAndUpdate = originals.eventFindOneAndUpdate;
  Event.updateOne = originals.eventUpdateOne;
  EventEntry.find = originals.entryFind;
  EventJudgeAssignment.find = originals.judgeAssignmentFind;
  EventSessionAllocation.create = originals.allocationCreate;
  EventSessionAllocation.findOne = originals.allocationFindOne;
  AuditRecord.create = originals.auditCreate;
  Notification.create = originals.notificationCreate;
  FestivalSettings.findOne = originals.settingsFindOne;
  FestivalSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
  User.findById = originals.userFindById;
  User.find = originals.userFind;
  User.updateOne = originals.userUpdateOne;
  Venue.findById = originals.venueFindById;
  Venue.findOneAndUpdate = originals.venueFindOneAndUpdate;
  waitlistService.settleWaitlistsInSession = originals.settleWaitlistsInSession;
  mongoose.connection.transaction = originals.transaction;
});

test.afterEach(() => {
  allocations.length = 0;
  audits.length = 0;
  entries.length = 0;
  assignments.length = 0;
  notifications.length = 0;
  waitlistSettlements.length = 0;
});

async function request(path, { user, method = "GET", body } = {}) {
  const headers = user
    ? { authorization: `Bearer ${authService.createToken(user)}` }
    : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function validSchedule(venue, overrides = {}) {
  return {
    venueId: venue.id,
    programDay: "2027-06-30",
    startTime: "09:00",
    endTime: "10:30",
    expectedVersion: 0,
    ...overrides,
  };
}

test("only the owning organizer can read or change an event allocation", async () => {
  const venue = makeVenue("LAB-01", 40);
  const event = makeEvent(organizer);

  const anonymous = await request(`/api/events/${event.id}/allocation`);
  assert.equal(anonymous.status, 401);

  const otherOwner = await request(`/api/events/${event.id}/allocation`, {
    user: otherOrganizer,
    method: "PUT",
    body: validSchedule(venue),
  });
  assert.equal(otherOwner.status, 403);

  const adminResponse = await request(`/api/events/${event.id}/allocation`, {
    user: admin,
    method: "PUT",
    body: validSchedule(venue),
  });
  assert.equal(adminResponse.status, 403);

  const participantResponse = await request(`/api/events/${event.id}/allocation`, {
    user: participant,
    method: "PUT",
    body: validSchedule(venue),
  });
  assert.equal(participantResponse.status, 403);
  assert.equal(allocations.length, 0);
  assert.equal(event.programState, "unscheduled");
});

test("judge assignment APIs reject anonymous and non-organizer access", async () => {
  const event = makeEvent(organizer, { format: "Competition" });
  const anonymous = await request(`/api/events/${event.id}/judges`);
  assert.equal(anonymous.status, 401);

  const participantResponse = await request(`/api/events/${event.id}/judges`, {
    user: participant,
  });
  assert.equal(participantResponse.status, 403);

  const adminResponse = await request(`/api/events/${event.id}/judges`, {
    user: admin,
    method: "PUT",
    body: {},
  });
  assert.equal(adminResponse.status, 403);
});

test("competitions require exactly three active judges before scheduling", async () => {
  const venue = makeVenue("JUDGED-01", 40);
  const event = makeEvent(organizer, { format: "Competition" });
  const withoutJudges = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(venue),
  });
  assert.equal(withoutJudges.status, 409);
  assert.match((await withoutJudges.json()).error.message, /three distinct judges/i);
  assert.equal(event.programState, "unscheduled");

  makeThreeJudgeAssignments(event);
  const scheduled = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(venue),
  });
  assert.equal(scheduled.status, 200);
  assert.equal(event.programState, "scheduled");
});

test("organizers can allocate and move events with immutable version snapshots", async () => {
  const firstVenue = makeVenue("AUD-01", 50);
  const secondVenue = makeVenue("AUD-02", 60);
  const event = makeEvent(organizer, {
    format: "Competition",
    capacity: 12,
    startsAt: new Date("2027-06-01T04:00:00.000Z"),
    endsAt: new Date("2027-06-02T04:00:00.000Z"),
  });
  makeThreeJudgeAssignments(event);
  const originalRegistrationStart = event.startsAt.getTime();
  const originalRegistrationEnd = event.endsAt.getTime();

  const response = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(firstVenue, {
      startTime: "09:30",
      endTime: "11:00",
    }),
  });
  assert.equal(response.status, 200);
  const firstResult = await response.json();
  assert.equal(firstResult.event.programState, "scheduled");
  assert.equal(firstResult.event.scheduleVersion, 1);
  assert.equal(firstResult.event.programDay, "2027-06-30");
  assert.equal(firstResult.event.sessionStartsAt, "2027-06-30T04:30:00.000Z");
  assert.equal(firstResult.event.sessionEndsAt, "2027-06-30T06:00:00.000Z");
  assert.equal(firstResult.event.venue, firstVenue.name);
  assert.equal(firstResult.allocation.venueSeatCountSnapshot, 50);
  assert.equal(firstResult.allocation.festivalAt, settings.festivalClock.toISOString());
  assert.equal(firstResult.allocation.previousVersion, null);
  assert.equal(event.startsAt.getTime(), originalRegistrationStart);
  assert.equal(event.endsAt.getTime(), originalRegistrationEnd);

  const current = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
  });
  assert.equal(current.status, 200);
  assert.equal((await current.json()).expectedVersion, 1);

  const moved = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(secondVenue, {
      startTime: "13:00",
      endTime: "14:30",
      expectedVersion: 1,
      programDay: "2027-07-01",
    }),
  });
  assert.equal(moved.status, 200);
  const movedResult = await moved.json();
  assert.equal(movedResult.event.scheduleVersion, 2);
  assert.equal(movedResult.event.venueRef, secondVenue.id);
  assert.equal(movedResult.allocation.previousVersion, 1);
  assert.equal(movedResult.allocation.version, 2);
  assert.equal(allocations.length, 2);
  assert.equal(waitlistSettlements.length, 2);
  assert.ok(waitlistSettlements.every((session) => session.mocked));

  const stale = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(firstVenue, { expectedVersion: 1 }),
  });
  assert.equal(stale.status, 409);
  assert.equal(event.scheduleVersion, 2);
  assert.equal(allocations.length, 2);

  const unschedule = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: {
      ...validSchedule(firstVenue, { expectedVersion: 2 }),
      programState: "unscheduled",
    },
  });
  assert.equal(unschedule.status, 400);
  assert.equal(event.programState, "scheduled");
});

test("scheduling validates festival day, Pakistan boundaries, duration, and seat needs", async () => {
  const venue = makeVenue("SMALL-01", 39);
  const event = makeEvent(organizer, { format: "Competition", capacity: 10 });
  makeThreeJudgeAssignments(event);
  const initialAllocationCount = allocations.length;
  const invalidSchedules = [
    { programDay: "2027-06-29" },
    { programDay: "2027-07-03" },
    { startTime: "08:30" },
    { startTime: "18:30" },
    { startTime: "09:15" },
    { startTime: "17:30", endTime: "18:30" },
    { startTime: "10:00", endTime: "09:30" },
    { startTime: "09:00", endTime: "09:00" },
  ];

  for (const overrides of invalidSchedules) {
    const response = await request(`/api/events/${event.id}/allocation`, {
      user: organizer,
      method: "PUT",
      body: validSchedule(venue, overrides),
    });
    assert.equal(response.status, 400, JSON.stringify(overrides));
  }

  const insufficientSeats = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(venue, {
      startTime: "17:30",
      endTime: "18:00",
    }),
  });
  assert.equal(insufficientSeats.status, 409);
  assert.match(
    (await insufficientSeats.json()).error.message,
    /requires 40 seats/i,
  );
  assert.equal(event.programState, "unscheduled");
  assert.equal(allocations.length, initialAllocationCount);

  const exactCapacityVenue = makeVenue("COMP-40", 40);
  const exactlyEnough = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(exactCapacityVenue),
  });
  assert.equal(exactlyEnough.status, 200);
  assert.equal((await exactlyEnough.json()).allocation.venueSeatCountSnapshot, 40);

  const workshopVenue = makeVenue("WORK-19", 19);
  const workshop = makeEvent(organizer, { format: "Workshop", capacity: 20 });
  const workshopTooSmall = await request(`/api/events/${workshop.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(workshopVenue),
  });
  assert.equal(workshopTooSmall.status, 409);
  assert.match((await workshopTooSmall.json()).error.message, /requires 20 seats/i);

  const archivedVenue = makeVenue("ARCH-01", 100, "archived");
  archivedVenue.archivedAt = new Date("2027-01-01T00:00:00.000Z");
  const archivedResponse = await request(`/api/events/${workshop.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(archivedVenue),
  });
  assert.equal(archivedResponse.status, 409);
  assert.match((await archivedResponse.json()).error.message, /active venues/i);
});

test("venue overlap is rejected but back-to-back allocations are accepted", async () => {
  const venue = makeVenue("HALL-01", 60);
  const existing = makeEvent(organizer, {
    programState: "scheduled",
    venueRef: venue.id,
    programDay: "2027-06-30",
    sessionStartsAt: new Date("2027-06-30T04:00:00.000Z"),
    sessionEndsAt: new Date("2027-06-30T05:00:00.000Z"),
    scheduleVersion: 1,
  });
  const conflicting = makeEvent(organizer);

  const overlap = await request(`/api/events/${conflicting.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(venue, {
      startTime: "09:30",
      endTime: "10:30",
    }),
  });
  assert.equal(overlap.status, 409);
  const overlapBody = await overlap.json();
  assert.match(overlapBody.error.message, /overlapping session/i);
  assert.equal(overlapBody.error.conflicts[0].type, "venue");
  assert.equal(overlapBody.error.conflicts[0].conflictingEventId, existing.id);

  const backToBack = await request(`/api/events/${conflicting.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(venue, {
      startTime: "10:00",
      endTime: "11:00",
    }),
  });
  assert.equal(backToBack.status, 200);
  assert.equal(conflicting.programState, "scheduled");
  assert.equal(existing.programState, "scheduled");
});

test("participant conflicts reject a move without exposing roster data or changing the allocation", async () => {
  const initialAllocationCount = allocations.length;
  const oldVenue = makeVenue("OLD-01", 40);
  const newVenue = makeVenue("NEW-01", 40);
  const moving = makeEvent(organizer, {
    programState: "scheduled",
    venueRef: oldVenue.id,
    programDay: "2027-06-30",
    sessionStartsAt: new Date("2027-06-30T04:00:00.000Z"),
    sessionEndsAt: new Date("2027-06-30T04:30:00.000Z"),
    scheduleVersion: 1,
  });
  const competing = makeEvent(otherOrganizer, {
    programState: "scheduled",
    venueRef: makeVenue("OTHER-01", 40).id,
    programDay: "2027-06-30",
    sessionStartsAt: new Date("2027-06-30T05:00:00.000Z"),
    sessionEndsAt: new Date("2027-06-30T06:00:00.000Z"),
    scheduleVersion: 1,
  });
  const movingEntry = makeConfirmedEntry(moving, participant);
  makeConfirmedEntry(competing, participant);
  const originalStart = moving.sessionStartsAt.toISOString();

  const response = await request(`/api/events/${moving.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(newVenue, {
      startTime: "09:30",
      endTime: "10:30",
      expectedVersion: 1,
    }),
  });
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.error.conflicts.length, 1);
  assert.deepEqual(body.error.conflicts[0], {
    type: "participant",
    entryId: String(movingEntry._id),
    conflictingEventId: competing.id,
    conflictingEventCode: competing.eventCode,
    programDay: "2027-06-30",
    sessionStartsAt: "2027-06-30T05:00:00.000Z",
    sessionEndsAt: "2027-06-30T06:00:00.000Z",
  });
  assert.equal(JSON.stringify(body).includes(String(participant._id)), false);
  assert.equal(JSON.stringify(body).includes("email"), false);
  assert.equal(String(moving.venueRef), oldVenue.id);
  assert.equal(moving.sessionStartsAt.toISOString(), originalStart);
  assert.equal(moving.scheduleVersion, 1);
  assert.equal(allocations.length, initialAllocationCount);
  assert.equal(notifications.length, 0);
});

test("back-to-back participant sessions do not conflict", async () => {
  const venue = makeVenue("ADJACENT-01", 40);
  const competingVenue = makeVenue("ADJACENT-02", 40);
  const event = makeEvent(organizer);
  const competing = makeEvent(otherOrganizer, {
    programState: "scheduled",
    venueRef: competingVenue.id,
    programDay: "2027-06-30",
    sessionStartsAt: new Date("2027-06-30T05:00:00.000Z"),
    sessionEndsAt: new Date("2027-06-30T06:00:00.000Z"),
    scheduleVersion: 1,
  });
  makeConfirmedEntry(event, participant);
  makeConfirmedEntry(competing, participant);

  const response = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(venue, { endTime: "10:00" }),
  });
  assert.equal(response.status, 200);
  assert.equal(event.programState, "scheduled");
});

test("active judge conflicts are reported without exposing judge identities", async () => {
  const initialAllocationCount = allocations.length;
  const judge = makeUser("Festival Judge", "judge");
  accounts.push(judge);
  const movingVenue = makeVenue("JUDGE-01", 40);
  const otherVenue = makeVenue("JUDGE-02", 40);
  const moving = makeEvent(organizer, { format: "Competition" });
  const competing = makeEvent(otherOrganizer, {
    format: "Competition",
    programState: "scheduled",
    venueRef: otherVenue.id,
    programDay: "2027-06-30",
    sessionStartsAt: new Date("2027-06-30T04:30:00.000Z"),
    sessionEndsAt: new Date("2027-06-30T05:30:00.000Z"),
    scheduleVersion: 1,
  });
  const assignment = makeThreeJudgeAssignments(moving, judge)[0];
  makeThreeJudgeAssignments(competing, judge);

  const response = await request(`/api/events/${moving.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(movingVenue),
  });
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.deepEqual(body.error.conflicts[0], {
    type: "judge",
    assignmentId: String(assignment._id),
    conflictingEventId: competing.id,
    conflictingEventCode: competing.eventCode,
    programDay: "2027-06-30",
    sessionStartsAt: "2027-06-30T04:30:00.000Z",
    sessionEndsAt: "2027-06-30T05:30:00.000Z",
  });
  assert.equal(JSON.stringify(body).includes(String(judge._id)), false);
  assert.equal(moving.programState, "unscheduled");
  assert.equal(allocations.length, initialAllocationCount);
});

test("confirmed participants receive deduplicated allocation and reschedule notifications", async () => {
  const venue = makeVenue("NOTICE-01", 40);
  const movedVenue = makeVenue("NOTICE-02", 40);
  const event = makeEvent(organizer);
  makeConfirmedEntry(event, participant);

  const allocated = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(venue),
  });
  assert.equal(allocated.status, 200);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].action, "event_allocated");
  assert.equal(notifications[0].recipient, participant._id);
  assert.match(notifications[0].dedupeKey, /:1:/);

  const rescheduled = await request(`/api/events/${event.id}/allocation`, {
    user: organizer,
    method: "PUT",
    body: validSchedule(movedVenue, {
      expectedVersion: 1,
      programDay: "2027-07-01",
      startTime: "13:00",
      endTime: "14:00",
    }),
  });
  assert.equal(rescheduled.status, 200);
  assert.equal(notifications.length, 2);
  assert.equal(notifications[1].action, "event_rescheduled");
  assert.match(notifications[1].dedupeKey, /:2:/);
  assert.notEqual(notifications[0].dedupeKey, notifications[1].dedupeKey);
  assert.equal(audits.length, 2);
  assert.deepEqual(
    audits.map(({ action }) => action),
    ["allocation_created", "allocation_moved"],
  );
  assert.equal(audits[0].before, null);
  assert.equal(audits[0].after.venue.code, "NOTICE-01");
  assert.equal(audits[1].before.venue.code, "NOTICE-01");
  assert.equal(audits[1].after.venue.code, "NOTICE-02");
});

test("simultaneous incompatible allocations to one venue allow only one request", async () => {
  const venue = makeVenue("RACE-01", 40);
  const firstEvent = makeEvent(organizer);
  const secondEvent = makeEvent(otherOrganizer);
  const [first, second] = await Promise.all([
    request(`/api/events/${firstEvent.id}/allocation`, {
      user: organizer,
      method: "PUT",
      body: validSchedule(venue),
    }),
    request(`/api/events/${secondEvent.id}/allocation`, {
      user: otherOrganizer,
      method: "PUT",
      body: validSchedule(venue),
    }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  assert.equal(
    [firstEvent, secondEvent].filter((event) => event.programState === "scheduled")
      .length,
    1,
  );
});
