const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

process.env.JWT_SECRET = "test-jwt-secret-with-more-than-thirty-two-characters";

const app = require("../src/app");
const Event = require("../src/models/Event");
const EventEntry = require("../src/models/EventEntry");
const FestivalSettings = require("../src/models/FestivalSettings");
const Notification = require("../src/models/Notification");
const Team = require("../src/models/Team");
const TeamInvitation = require("../src/models/TeamInvitation");
const User = require("../src/models/User");
const authService = require("../src/services/authService");
const waitlistService = require("../src/services/waitlistService");

const originals = {
  eventFind: Event.find,
  eventFindOne: Event.findOne,
  eventFindById: Event.findById,
  eventUpdateOne: Event.updateOne,
  entryCountDocuments: EventEntry.countDocuments,
  entryFindOne: EventEntry.findOne,
  entryFind: EventEntry.find,
  entryFindById: EventEntry.findById,
  entrySave: EventEntry.prototype.save,
  settingsFindOne: FestivalSettings.findOne,
  settingsUpdateOne: FestivalSettings.updateOne,
  notificationCreate: Notification.create,
  notificationFind: Notification.find,
  notificationFindOne: Notification.findOne,
  notificationCountDocuments: Notification.countDocuments,
  notificationSave: Notification.prototype.save,
  teamFindById: Team.findById,
  teamFindOne: Team.findOne,
  teamSave: Team.prototype.save,
  invitationFind: TeamInvitation.find,
  invitationFindOneAndUpdate: TeamInvitation.findOneAndUpdate,
  invitationSave: TeamInvitation.prototype.save,
  userCountDocuments: User.countDocuments,
  userFindById: User.findById,
  userUpdateOne: User.updateOne,
  transaction: mongoose.connection.transaction,
};

const users = new Map();
const events = new Map();
const entries = new Map();
const entryStatuses = new Map();
const teams = new Map();
const invitations = new Map();
const notifications = new Map();
let settings;
let transactionTail = Promise.resolve();
let server;
let baseUrl;

function valueFor(document, field) {
  return field.split(".").reduce((value, part) => {
    if (Array.isArray(value)) return value.map((item) => item?.[part]);
    return value?.[part];
  }, document);
}

function equals(actual, expected) {
  if (Array.isArray(actual)) return actual.some((value) => equals(value, expected));
  if (actual == null || expected == null) return actual == null && expected == null;
  return String(actual) === String(expected);
}

function matches(document, filter = {}) {
  return Object.entries(filter).every(([field, expected]) => {
    if (field === "$or") return expected.some((condition) => matches(document, condition));
    const actual = valueFor(document, field);
    if (expected && typeof expected === "object" && !(expected instanceof Date)) {
      if ("$in" in expected) {
        return expected.$in.some((candidate) => equals(actual, candidate));
      }
      if ("$ne" in expected) return !equals(actual, expected.$ne);
      if ("$lte" in expected) {
        return new Date(actual) <= new Date(expected.$lte);
      }
      if ("$lt" in expected) return new Date(actual) < new Date(expected.$lt);
      if ("$gte" in expected) return new Date(actual) >= new Date(expected.$gte);
      if ("$gt" in expected) return new Date(actual) > new Date(expected.$gt);
    }
    return equals(actual, expected);
  });
}

class MemoryQuery {
  constructor(resolve) {
    this.resolve = resolve;
    this.sortFields = null;
    this.skipValue = 0;
    this.limitValue = Infinity;
  }

  session() {
    return this;
  }

  select() {
    return this;
  }

  sort(fields) {
    this.sortFields = fields;
    return this;
  }

  skip(value) {
    this.skipValue = value;
    return this;
  }

  limit(value) {
    this.limitValue = value;
    return this;
  }

  then(onFulfilled, onRejected) {
    return Promise.resolve()
      .then(this.resolve)
      .then((result) => {
        if (Array.isArray(result) && this.sortFields) {
          result.sort((left, right) => {
            for (const [field, direction] of Object.entries(this.sortFields)) {
              const a = valueFor(left, field);
              const b = valueFor(right, field);
              if (equals(a, b)) continue;
              if (a == null) return -1 * direction;
              if (b == null) return direction;
              return (a < b ? -1 : 1) * direction;
            }
            return 0;
          });
        }
        if (Array.isArray(result)) {
          result = result.slice(this.skipValue, this.skipValue + this.limitValue);
        }
        return result;
      })
      .then(onFulfilled, onRejected);
  }
}

function query(resolve) {
  return new MemoryQuery(resolve);
}

function participant(name, email, role = "participant", division = "A") {
  const account = new User({
    name,
    university: "Test University",
    email,
    password: "example-password",
    academicDivision: division,
    role,
  });
  users.set(account.id, account);
  return account;
}

function createEvent({ format = "Workshop", capacity = 10, status = "published" } = {}) {
  const event = new Event({
    eventCode: `EVT${new mongoose.Types.ObjectId().toString().slice(-8).toUpperCase()}`,
    title: `${format} Registration Test`,
    description: "Test event",
    format,
    startsAt: new Date("2027-06-01T10:00:00.000Z"),
    endsAt: new Date("2027-06-02T10:00:00.000Z"),
    venue: "Lab",
    capacity,
    feePkr: 100,
    status,
    createdBy: new mongoose.Types.ObjectId(),
    festival: settings._id,
  });
  events.set(event.id, event);
  return event;
}

function request(path, user, method, body) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(user ? { authorization: `Bearer ${authService.createToken(user)}` } : {}),
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function historicalConfirmedEntry(participantId, eventId = new mongoose.Types.ObjectId()) {
  const entry = new EventEntry({
    event: eventId,
    eventCode: `OLD${new mongoose.Types.ObjectId().toString().slice(-8).toUpperCase()}`,
    eventFormat: "Workshop",
    entrantType: "individual",
    roster: [
      {
        participant: participantId,
        name: "Historical Participant",
        email: "historical@example.com",
        academicDivision: "A",
      },
    ],
    priorityDivision: "A",
    submittedAt: new Date("2026-01-01T00:00:00.000Z"),
    status: "confirmed",
    confirmedAt: new Date("2026-01-01T00:01:00.000Z"),
  });
  entries.set(entry.id, entry);
  entryStatuses.set(entry.id, entry.status);
  return entry;
}

async function createTeam(event, captain, members) {
  const team = new Team({
    event: event._id,
    eventCode: event.eventCode,
    name: "Registration Team",
    captain: captain._id,
    members: members.map((member) => ({
      participant: member._id,
      name: member.name,
      email: member.email,
      university: member.university,
      academicDivision: member.academicDivision,
    })),
  });
  await team.save();
  return team;
}

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  mongoose.connection.transaction = (work) => {
    const result = transactionTail.then(() =>
      work({ inTransaction: () => true }),
    );
    transactionTail = result.catch(() => {});
    return result;
  };
  Event.findById = (id) => query(() => events.get(String(id)) || null);
  Event.findOne = (filter) =>
    query(() => [...events.values()].find((event) => matches(event, filter)) || null);
  Event.find = (filter) =>
    query(() => [...events.values()].filter((event) => matches(event, filter)));
  Event.updateOne = (filter, update) =>
    query(() => {
      const event = [...events.values()].find((candidate) => matches(candidate, filter));
      if (!event) return { matchedCount: 0 };
      event.registrationLockVersion =
        (event.registrationLockVersion || 0) + update.$inc.registrationLockVersion;
      return { matchedCount: 1, modifiedCount: 1 };
    });

  FestivalSettings.findOne = () => query(() => settings);
  FestivalSettings.updateOne = (filter, update) =>
    query(() => {
      if (!matches(settings, filter)) return { matchedCount: 0 };
      settings.registrationLockVersion =
        (settings.registrationLockVersion || 0) +
        update.$inc.registrationLockVersion;
      return { matchedCount: 1, modifiedCount: 1 };
    });

  User.findById = (id) => query(() => users.get(String(id)) || null);
  User.countDocuments = (filter) =>
    query(() => [...users.values()].filter((user) => matches(user, filter)).length);
  User.updateOne = (filter, update) =>
    query(() => {
      const user = [...users.values()].find((candidate) => matches(candidate, filter));
      if (!user) return { matchedCount: 0 };
      user.registrationLockVersion =
        (user.registrationLockVersion || 0) + update.$inc.registrationLockVersion;
      return { matchedCount: 1, modifiedCount: 1 };
    });

  EventEntry.findOne = (filter) =>
    query(() => [...entries.values()].find((entry) => matches(entry, filter)) || null);
  EventEntry.find = (filter) =>
    query(() => [...entries.values()].filter((entry) => matches(entry, filter)));
  EventEntry.countDocuments = (filter) =>
    query(() => [...entries.values()].filter((entry) => matches(entry, filter)).length);
  EventEntry.findById = (id) =>
    query(() => {
      const current = entries.get(String(id));
      if (!current) return null;
      const previous = new EventEntry({
        ...current.toObject(),
        status: entryStatuses.get(String(id)) || current.status,
      });
      previous.isNew = false;
      previous.$__reset();
      return previous;
    });
  EventEntry.prototype.save = async function saveEntry(options = {}) {
    const previousStatus = entryStatuses.get(this.id);
    await this.validate();
    const previousEntry = await EventEntry.syncTeamLock(this, options.session);
    const storedPreviousStatus = previousEntry?.status || previousStatus;
    this.isNew = false;
    this.$__reset();
    entries.set(this.id, this);
    entryStatuses.set(this.id, this.status);
    if (
      ["confirmed", "waitlisted"].includes(storedPreviousStatus) &&
      !["confirmed", "waitlisted"].includes(this.status)
    ) {
      await waitlistService.settleWaitlistsInSession(options.session);
    }
    return this;
  };

  Team.findById = (id) => query(() => teams.get(String(id)) || null);
  Team.findOne = (filter) =>
    query(() => [...teams.values()].find((team) => matches(team, filter)) || null);
  Team.prototype.save = async function saveTeam() {
    await this.validate();
    this.isNew = false;
    this.$__reset();
    teams.set(this.id, this);
    return this;
  };

  TeamInvitation.find = (filter) =>
    query(() =>
      [...invitations.values()].filter((invitation) => matches(invitation, filter)),
    );
  TeamInvitation.findOneAndUpdate = (filter, update) =>
    query(async () => {
      const invitation = [...invitations.values()].find((item) => matches(item, filter));
      if (!invitation) return null;
      invitation.set(update.$set);
      await invitation.validate();
      invitations.set(invitation.id, invitation);
      return invitation;
    });
  TeamInvitation.prototype.save = async function saveInvitation() {
    await this.validate();
    this.isNew = false;
    invitations.set(this.id, this);
    return this;
  };

  Notification.create = async (documents) => {
    const created = documents.map((document) => new Notification(document));
    for (const notification of created) {
      await notification.validate();
      notifications.set(notification.id, notification);
    }
    return created;
  };
  Notification.find = (filter) =>
    query(() =>
      [...notifications.values()].filter((notification) =>
        matches(notification, filter),
      ),
    );
  Notification.findOne = (filter) =>
    query(() =>
      [...notifications.values()].find((notification) =>
        matches(notification, filter),
      ) || null,
    );
  Notification.countDocuments = (filter) =>
    query(() =>
      [...notifications.values()].filter((notification) =>
        matches(notification, filter),
      ).length,
    );
  Notification.prototype.save = async function saveNotification() {
    await this.validate();
    this.isNew = false;
    this.$__reset();
    notifications.set(this.id, this);
    return this;
  };
});

test.beforeEach(() => {
  users.clear();
  events.clear();
  entries.clear();
  entryStatuses.clear();
  teams.clear();
  invitations.clear();
  notifications.clear();
  transactionTail = Promise.resolve();
  settings = new FestivalSettings({
    festivalName: "Registration Test Festival",
    festivalClock: new Date("2027-06-01T10:00:00.000Z"),
    festivalStartDate: "2027-06-03",
    festivalEndDate: "2027-06-05",
  });
  participant("Workshop Participant", "workshop@example.com", "participant", "B");
  participant("Team Captain", "captain@example.com", "participant", "A");
  participant("Team Member", "member@example.com", "participant", "C");
  participant("Other Participant", "other@example.com");
  participant("Race Participant", "race@example.com");
  participant("Organizer", "organizer@example.com", "organizer");
  participant("Other Organizer", "other-organizer@example.com", "organizer");
  participant("Judge", "judge@example.com", "judge");
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  Event.findById = originals.eventFindById;
  Event.find = originals.eventFind;
  Event.findOne = originals.eventFindOne;
  Event.updateOne = originals.eventUpdateOne;
  EventEntry.countDocuments = originals.entryCountDocuments;
  EventEntry.findOne = originals.entryFindOne;
  EventEntry.find = originals.entryFind;
  EventEntry.findById = originals.entryFindById;
  EventEntry.prototype.save = originals.entrySave;
  FestivalSettings.findOne = originals.settingsFindOne;
  FestivalSettings.updateOne = originals.settingsUpdateOne;
  Notification.create = originals.notificationCreate;
  Notification.find = originals.notificationFind;
  Notification.findOne = originals.notificationFindOne;
  Notification.countDocuments = originals.notificationCountDocuments;
  Notification.prototype.save = originals.notificationSave;
  Team.findById = originals.teamFindById;
  Team.findOne = originals.teamFindOne;
  Team.prototype.save = originals.teamSave;
  TeamInvitation.find = originals.invitationFind;
  TeamInvitation.findOneAndUpdate = originals.invitationFindOneAndUpdate;
  TeamInvitation.prototype.save = originals.invitationSave;
  User.countDocuments = originals.userCountDocuments;
  User.findById = originals.userFindById;
  User.updateOne = originals.userUpdateOne;
  mongoose.connection.transaction = originals.transaction;
});

test("registered participants can confirm individual workshops with immutable entrant snapshots", async () => {
  const user = [...users.values()].find((account) => account.email === "workshop@example.com");
  const event = createEvent({ format: "Workshop" });

  const anonymous = await request(`/api/events/${event.id}/entries`, null, "POST", {});
  assert.equal(anonymous.status, 401);

  for (const email of ["organizer@example.com", "judge@example.com"]) {
    const staff = [...users.values()].find((account) => account.email === email);
    const denied = await request(`/api/events/${event.id}/entries`, staff, "POST", {});
    assert.equal(denied.status, 403);
  }

  const response = await request(`/api/events/${event.id}/entries`, user, "POST", {});
  assert.equal(response.status, 201);
  const { entry } = await response.json();
  assert.equal(entry.eventCode, event.eventCode);
  assert.equal(entry.eventFormat, "Workshop");
  assert.equal(entry.entrantType, "individual");
  assert.equal(entry.status, "confirmed");
  assert.equal(entry.roster.length, 1);
  assert.equal(entry.roster[0].participant, user.id);
  assert.equal(entry.roster[0].email, user.email);
  assert.equal(entry.roster[0].university, user.university);
  assert.equal(entry.priorityDivision, "B");
  assert.ok(entry.submittedAt);
  assert.ok(entry.confirmedAt);
  assert.equal(
    [...notifications.values()].filter((notice) => notice.action === "entry_confirmed").length,
    1,
  );
});

test("participants can inspect entry history, allowance, and public event availability", async () => {
  const entrant = [...users.values()].find((account) => account.email === "workshop@example.com");
  const organizer = [...users.values()].find((account) => account.email === "organizer@example.com");
  const event = createEvent({ capacity: 2 });
  const submitted = await request(`/api/events/${event.id}/entries`, entrant, "POST", {});
  assert.equal(submitted.status, 201);
  historicalConfirmedEntry(entrant._id);

  const historyResponse = await request("/api/entries/me", entrant, "GET");
  assert.equal(historyResponse.status, 200);
  const history = await historyResponse.json();
  assert.equal(history.confirmedCount, 2);
  assert.equal(history.remainingAllowance, 1);
  assert.equal(history.entries.length, 2);

  const summaryResponse = await request(
    `/api/events/${event.id}/registration-summary`,
    null,
    "GET",
  );
  assert.equal(summaryResponse.status, 200);
  const summary = await summaryResponse.json();
  assert.equal(summary.capacity, 2);
  assert.equal(summary.occupancy, 1);
  assert.equal(summary.vacancies, 1);
  assert.equal(summary.queueSize, 0);
  assert.equal(summary.registrationOpen, true);

  const forbiddenHistory = await request("/api/entries/me", organizer, "GET");
  assert.equal(forbiddenHistory.status, 403);
});

test("organizers can inspect owned-event ordered claims and current allowance blockers only", async () => {
  const organizer = [...users.values()].find((account) => account.email === "organizer@example.com");
  const otherOrganizer = [...users.values()].find((account) => account.email === "other-organizer@example.com");
  const entrant = [...users.values()].find((account) => account.email === "race@example.com");
  const event = createEvent({ capacity: 1 });
  event.createdBy = organizer._id;
  const occupant = [...users.values()].find((account) => account.email === "other@example.com");
  const confirmed = await request(`/api/events/${event.id}/entries`, occupant, "POST", {});
  assert.equal(confirmed.status, 201);

  for (let index = 0; index < 3; index += 1) {
    historicalConfirmedEntry(entrant._id);
  }
  const waitingEntry = new EventEntry({
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    entrantType: "individual",
    roster: [{
      participant: entrant._id,
      name: entrant.name,
      email: entrant.email,
      university: entrant.university,
      academicDivision: entrant.academicDivision,
    }],
    priorityDivision: entrant.academicDivision,
    submittedAt: new Date("2027-06-01T10:01:00.000Z"),
    status: "waitlisted",
  });
  await waitingEntry.validate();
  entries.set(waitingEntry.id, waitingEntry);
  entryStatuses.set(waitingEntry.id, waitingEntry.status);

  const response = await request(`/api/events/${event.id}/entries`, organizer, "GET");
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.summary.occupancy, 1);
  assert.equal(report.summary.vacancies, 0);
  assert.equal(report.summary.queueSize, 1);
  const claim = report.entries.find((entry) => entry.status === "waitlisted");
  assert.equal(claim.queuePosition, 1);
  assert.equal(claim.blockers.length, 1);
  assert.equal(claim.blockers[0].confirmedEntries, 3);

  const forbidden = await request(`/api/events/${event.id}/entries`, otherOrganizer, "GET");
  assert.equal(forbidden.status, 404);
});

test("participants can read notifications and persist their read state", async () => {
  const entrant = [...users.values()].find((account) => account.email === "workshop@example.com");
  const organizer = [...users.values()].find((account) => account.email === "organizer@example.com");
  const event = createEvent();
  const submitted = await request(`/api/events/${event.id}/entries`, entrant, "POST", {});
  const { entry } = await submitted.json();
  const notification = new Notification({
    recipient: entrant._id,
    event: event._id,
    eventCode: event.eventCode,
    action: "entry_confirmed",
    entry: entry._id,
    dedupeKey: `inbox-test:${entry._id}`,
    createdAt: new Date(Date.now() - 1000),
    updatedAt: new Date(Date.now() - 1000),
  });
  await notification.validate();
  notifications.set(notification.id, notification);

  const response = await request("/api/notifications", entrant, "GET");
  assert.equal(response.status, 200);
  const inbox = await response.json();
  assert.equal(inbox.unreadCount, 2);
  const readResponse = await request(
    `/api/notifications/${notification.id}/read`,
    entrant,
    "PATCH",
    {},
  );
  assert.equal(readResponse.status, 200);
  assert.ok(notifications.get(notification.id).readAt);

  const refreshed = await request("/api/notifications", entrant, "GET");
  assert.equal((await refreshed.json()).unreadCount, 1);
  const forbidden = await request("/api/notifications", organizer, "GET");
  assert.equal(forbidden.status, 403);
});

test("team entry requires the captain, snapshots all accepted members, and locks the roster", async () => {
  const captain = [...users.values()].find((account) => account.email === "captain@example.com");
  const member = [...users.values()].find((account) => account.email === "member@example.com");
  const other = [...users.values()].find((account) => account.email === "other@example.com");
  const event = createEvent({ format: "Competition" });
  const team = await createTeam(event, captain, [captain, member]);
  const pendingInvitation = new TeamInvitation({
    team: team._id,
    event: event._id,
    eventCode: event.eventCode,
    teamName: team.name,
    sender: captain._id,
    senderName: captain.name,
    senderEmail: captain.email,
    recipient: other._id,
    recipientName: other.name,
    recipientEmail: other.email,
  });
  await pendingInvitation.save();

  const denied = await request(
    `/api/events/${event.id}/entries`,
    member,
    "POST",
    { teamId: team.id },
  );
  assert.equal(denied.status, 403);
  assert.equal(teams.get(team.id).rosterLocked, false);

  const submitted = await request(
    `/api/events/${event.id}/entries`,
    captain,
    "POST",
    { teamId: team.id },
  );
  assert.equal(submitted.status, 201);
  const { entry } = await submitted.json();
  assert.equal(entry.status, "confirmed");
  assert.equal(entry.teamName, team.name);
  assert.equal(entry.roster.length, 2);
  assert.deepEqual(
    entry.roster.map((item) => item.participant).sort(),
    [captain.id, member.id].sort(),
  );
  assert.equal(entry.captain, captain.id);
  assert.equal(entry.captainSnapshot.email, captain.email);
  assert.equal(entry.captainSnapshot.university, captain.university);
  assert.ok(entry.roster.every((item) => item.university === "Test University"));
  assert.equal(entry.priorityDivision, "A");
  assert.equal(teams.get(team.id).rosterLocked, true);
  assert.equal(teams.get(team.id).lockedByEntry.toString(), entry._id);
  assert.equal(invitations.get(pendingInvitation.id).status, "expired");

  const duplicateSubmission = await request(
    `/api/events/${event.id}/entries`,
    captain,
    "POST",
    { teamId: team.id },
  );
  assert.equal(duplicateSubmission.status, 409);

  const invalidTeam = await createTeam(event, other, [other]);
  const tooSmall = await request(
    `/api/events/${event.id}/entries`,
    other,
    "POST",
    { teamId: invalidTeam.id },
  );
  assert.equal(tooSmall.status, 400);
});

test("three confirmed entries across closed events block immediate confirmation but not a full-event waitlist claim", async () => {
  const user = [...users.values()].find((account) => account.email === "workshop@example.com");
  const event = createEvent({ format: "Workshop", capacity: 10 });
  for (let index = 0; index < 3; index += 1) {
    historicalConfirmedEntry(user._id);
  }

  const blocked = await request(`/api/events/${event.id}/entries`, user, "POST", {});
  assert.equal(blocked.status, 409);
  assert.equal(
    [...entries.values()].filter((entry) => String(entry.event) === event.id).length,
    0,
  );

  event.capacity = 1;
  const other = [...users.values()].find((account) => account.email === "other@example.com");
  const occupyingEntry = new EventEntry({
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    entrantType: "individual",
    roster: [
      {
        participant: other._id,
        name: other.name,
        email: other.email,
        academicDivision: other.academicDivision,
      },
    ],
    priorityDivision: other.academicDivision,
    submittedAt: new Date(),
    status: "confirmed",
    confirmedAt: new Date(),
  });
  entries.set(occupyingEntry.id, occupyingEntry);
  entryStatuses.set(occupyingEntry.id, occupyingEntry.status);

  const waitlisted = await request(`/api/events/${event.id}/entries`, user, "POST", {});
  assert.equal(waitlisted.status, 201);
  const { entry } = await waitlisted.json();
  assert.equal(entry.status, "waitlisted");
  assert.equal(entry.confirmedAt, null);
  assert.ok(
    [...notifications.values()].some((notice) => notice.action === "entry_waitlisted"),
  );
});

test("waitlisted entries do not consume the confirmed-entry allowance", async () => {
  const user = [...users.values()].find((account) => account.email === "workshop@example.com");
  historicalConfirmedEntry(user._id);
  historicalConfirmedEntry(user._id);
  const fullEvent = createEvent({ format: "Workshop", capacity: 1 });
  const other = [...users.values()].find((account) => account.email === "other@example.com");
  const occupyingEntry = new EventEntry({
    event: fullEvent._id,
    eventCode: fullEvent.eventCode,
    eventFormat: "Workshop",
    entrantType: "individual",
    roster: [
      {
        participant: other._id,
        name: other.name,
        email: other.email,
        academicDivision: other.academicDivision,
      },
    ],
    priorityDivision: other.academicDivision,
    submittedAt: new Date(),
    status: "confirmed",
    confirmedAt: new Date(),
  });
  entries.set(occupyingEntry.id, occupyingEntry);
  entryStatuses.set(occupyingEntry.id, occupyingEntry.status);

  const waitlisted = await request(
    `/api/events/${fullEvent.id}/entries`,
    user,
    "POST",
    {},
  );
  assert.equal(waitlisted.status, 201);
  assert.equal((await waitlisted.json()).entry.status, "waitlisted");

  const availableEvent = createEvent({ format: "Workshop" });
  const confirmed = await request(
    `/api/events/${availableEvent.id}/entries`,
    user,
    "POST",
    {},
  );
  assert.equal(confirmed.status, 201);
  assert.equal((await confirmed.json()).entry.status, "confirmed");
  assert.equal(
    [...entries.values()].filter(
      (entry) =>
        entry.status === "confirmed" &&
        entry.roster.some((member) => String(member.participant) === user.id),
    ).length,
    3,
  );
});

test("team allowance checks include every member, while full competitions accept blocked teams onto the waitlist", async () => {
  const captain = [...users.values()].find((account) => account.email === "captain@example.com");
  const member = [...users.values()].find((account) => account.email === "member@example.com");
  const other = [...users.values()].find((account) => account.email === "other@example.com");
  const event = createEvent({ format: "Competition", capacity: 10 });
  const team = await createTeam(event, captain, [captain, member]);
  historicalConfirmedEntry(captain._id);
  historicalConfirmedEntry(captain._id);
  for (let index = 0; index < 3; index += 1) historicalConfirmedEntry(member._id);

  const rejected = await request(
    `/api/events/${event.id}/entries`,
    captain,
    "POST",
    { teamId: team.id },
  );
  assert.equal(rejected.status, 409);
  assert.equal(teams.get(team.id).rosterLocked, false);

  event.capacity = 1;
  const occupyingEntry = new EventEntry({
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    entrantType: "individual",
    roster: [
      {
        participant: other._id,
        name: other.name,
        email: other.email,
        academicDivision: other.academicDivision,
      },
    ],
    priorityDivision: other.academicDivision,
    submittedAt: new Date(),
    status: "confirmed",
    confirmedAt: new Date(),
  });
  entries.set(occupyingEntry.id, occupyingEntry);

  const waitlisted = await request(
    `/api/events/${event.id}/entries`,
    captain,
    "POST",
    { teamId: team.id },
  );
  assert.equal(waitlisted.status, 201);
  const { entry } = await waitlisted.json();
  assert.equal(entry.status, "waitlisted");
  assert.equal(entry.roster.length, 2);
  assert.equal(teams.get(team.id).rosterLocked, true);
});

test("simultaneous registrations serialize duplicate and festival-allowance decisions", async () => {
  const user = [...users.values()].find((account) => account.email === "workshop@example.com");
  const event = createEvent({ format: "Workshop" });
  const submissions = await Promise.all([
    request(`/api/events/${event.id}/entries`, user, "POST", {}),
    request(`/api/events/${event.id}/entries`, user, "POST", {}),
  ]);
  assert.deepEqual(
    submissions.map((response) => response.status).sort(),
    [201, 409],
  );
  assert.equal(
    [...entries.values()].filter((entry) => String(entry.event) === event.id).length,
    1,
  );

  const secondEvent = createEvent({ format: "Workshop" });
  const raceParticipant = [...users.values()].find(
    (account) => account.email === "race@example.com",
  );
  historicalConfirmedEntry(raceParticipant._id);
  historicalConfirmedEntry(raceParticipant._id);
  const concurrentAllowance = await Promise.all([
    request(`/api/events/${event.id}/entries`, raceParticipant, "POST", {}),
    request(`/api/events/${secondEvent.id}/entries`, raceParticipant, "POST", {}),
  ]);
  assert.deepEqual(
    concurrentAllowance.map((response) => response.status).sort(),
    [201, 409],
  );
  assert.equal(
    [...entries.values()].filter(
      (entry) =>
        entry.status === "confirmed" &&
        entry.roster.some(
          (member) => String(member.participant) === raceParticipant.id,
        ),
    ).length,
    3,
  );
});

test("simultaneous entrants cannot exceed event capacity", async () => {
  const first = [...users.values()].find((account) => account.email === "workshop@example.com");
  const second = [...users.values()].find((account) => account.email === "other@example.com");
  const event = createEvent({ format: "Workshop", capacity: 1 });

  const responses = await Promise.all([
    request(`/api/events/${event.id}/entries`, first, "POST", {}),
    request(`/api/events/${event.id}/entries`, second, "POST", {}),
  ]);
  assert.deepEqual(responses.map((response) => response.status), [201, 201]);
  const createdEntries = [...entries.values()].filter(
    (entry) => String(entry.event) === event.id,
  );
  assert.equal(createdEntries.length, 2);
  assert.equal(
    createdEntries.filter((entry) => entry.status === "confirmed").length,
    1,
  );
  assert.equal(
    createdEntries.filter((entry) => entry.status === "waitlisted").length,
    1,
  );
});

test("a fresh registration promotes an eligible existing claim before taking the remaining place", async () => {
  const queued = [...users.values()].find((account) => account.email === "race@example.com");
  const newApplicant = [...users.values()].find(
    (account) => account.email === "other@example.com",
  );
  const occupantParticipant = [...users.values()].find(
    (account) => account.email === "captain@example.com",
  );
  const event = createEvent({ format: "Workshop", capacity: 2 });
  const occupant = new EventEntry({
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    entrantType: "individual",
    roster: [
      {
        participant: occupantParticipant._id,
        name: occupantParticipant.name,
        email: occupantParticipant.email,
        academicDivision: occupantParticipant.academicDivision,
      },
    ],
    priorityDivision: occupantParticipant.academicDivision,
    submittedAt: new Date("2027-06-01T09:00:00.000Z"),
    status: "confirmed",
    confirmedAt: new Date("2027-06-01T09:00:00.000Z"),
  });
  entries.set(occupant.id, occupant);
  entryStatuses.set(occupant.id, occupant.status);
  const queuedEntry = new EventEntry({
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    entrantType: "individual",
    roster: [
      {
        participant: queued._id,
        name: queued.name,
        email: queued.email,
        academicDivision: queued.academicDivision,
      },
    ],
    priorityDivision: "A",
    submittedAt: new Date("2027-06-01T09:01:00.000Z"),
    status: "waitlisted",
    confirmedAt: null,
  });
  entries.set(queuedEntry.id, queuedEntry);
  entryStatuses.set(queuedEntry.id, queuedEntry.status);
  const originalQueueId = queuedEntry.id;
  const originalQueueTime = queuedEntry.submittedAt.getTime();

  const response = await request(
    `/api/events/${event.id}/entries`,
    newApplicant,
    "POST",
    {},
  );
  assert.equal(response.status, 201);
  const { entry: freshEntry } = await response.json();
  assert.equal(entries.get(queuedEntry.id).status, "confirmed");
  assert.equal(queuedEntry.status, "confirmed");
  assert.equal(queuedEntry.id, originalQueueId);
  assert.equal(queuedEntry.submittedAt.getTime(), originalQueueTime);
  assert.ok(queuedEntry.confirmedAt);
  assert.equal(freshEntry.status, "waitlisted");
});

test("workshop entrants and event owners can withdraw before close with owner reasons enforced", async () => {
  const entrant = [...users.values()].find((account) => account.email === "workshop@example.com");
  const other = [...users.values()].find((account) => account.email === "other@example.com");
  const owner = [...users.values()].find((account) => account.email === "organizer@example.com");
  const event = createEvent({ format: "Workshop" });
  event.createdBy = owner._id;

  const submitted = await request(`/api/events/${event.id}/entries`, entrant, "POST", {});
  const entry = entries.get((await submitted.json()).entry._id);

  const unauthorized = await request(
    `/api/entries/${entry.id}/withdraw`,
    other,
    "POST",
    {},
  );
  assert.equal(unauthorized.status, 403);
  assert.equal(entry.status, "confirmed");

  const ownerNoReason = await request(
    `/api/entries/${entry.id}/withdraw`,
    owner,
    "POST",
    {},
  );
  assert.equal(ownerNoReason.status, 400);
  assert.equal(entry.status, "confirmed");

  settings.festivalClock = new Date("2027-06-02T09:59:00.000Z");
  const withdrawn = await request(
    `/api/entries/${entry.id}/withdraw`,
    entrant,
    "POST",
    { reason: "Changed plans" },
  );
  assert.equal(withdrawn.status, 200);
  const updatedEntry = entries.get(entry.id);
  assert.equal(updatedEntry.status, "withdrawn");
  assert.equal(String(updatedEntry.withdrawal.actor), entrant.id);
  assert.equal(updatedEntry.withdrawal.reason, "Changed plans");
  assert.equal(
    updatedEntry.withdrawal.at.toISOString(),
    settings.festivalClock.toISOString(),
  );

  const noticeCount = [...notifications.values()].filter(
    (notice) => notice.action === "entry_withdrawn",
  ).length;
  const repeated = await request(
    `/api/entries/${entry.id}/withdraw`,
    entrant,
    "POST",
    {},
  );
  assert.equal(repeated.status, 200);
  assert.equal(entries.get(entry.id).status, "withdrawn");
  assert.equal(
    [...notifications.values()].filter((notice) => notice.action === "entry_withdrawn")
      .length,
    noticeCount,
  );
});

test("event owners can withdraw with a reason; participants cannot withdraw another entrant's claim", async () => {
  const entrant = [...users.values()].find((account) => account.email === "workshop@example.com");
  const other = [...users.values()].find((account) => account.email === "other@example.com");
  const owner = [...users.values()].find((account) => account.email === "organizer@example.com");
  const event = createEvent({ format: "Workshop" });
  event.createdBy = owner._id;
  const submitted = await request(`/api/events/${event.id}/entries`, entrant, "POST", {});
  const entry = entries.get((await submitted.json()).entry._id);

  const participantDenied = await request(
    `/api/entries/${entry.id}/withdraw`,
    other,
    "POST",
    {},
  );
  assert.equal(participantDenied.status, 403);

  const ownerWithdraw = await request(
    `/api/entries/${entry.id}/withdraw`,
    owner,
    "POST",
    { reason: "Event logistics changed" },
  );
  assert.equal(ownerWithdraw.status, 200);
  assert.equal(entries.get(entry.id).status, "withdrawn");
  assert.equal(String(entries.get(entry.id).withdrawal.actor), owner.id);
  assert.equal(entries.get(entry.id).withdrawal.reason, "Event logistics changed");
});

test("withdrawal releases capacity for eligible claims and allows a fresh entry with a new ID", async () => {
  const withdrawing = [...users.values()].find(
    (account) => account.email === "workshop@example.com",
  );
  const waiting = [...users.values()].find((account) => account.email === "race@example.com");
  const event = createEvent({ format: "Workshop", capacity: 1 });
  const confirmedResponse = await request(
    `/api/events/${event.id}/entries`,
    withdrawing,
    "POST",
    {},
  );
  const confirmedId = (await confirmedResponse.json()).entry._id;
  const waitlistedResponse = await request(
    `/api/events/${event.id}/entries`,
    waiting,
    "POST",
    {},
  );
  const waitlistedId = (await waitlistedResponse.json()).entry._id;
  assert.equal(entries.get(waitlistedId).status, "waitlisted");
  const originalSubmissionTime = entries.get(waitlistedId).submittedAt.getTime();

  const withdrawn = await request(
    `/api/entries/${confirmedId}/withdraw`,
    withdrawing,
    "POST",
    {},
  );
  assert.equal(withdrawn.status, 200);
  assert.equal(entries.get(waitlistedId).status, "confirmed");
  assert.equal(
    entries.get(waitlistedId).submittedAt.getTime(),
    originalSubmissionTime,
  );

  const fresh = await request(`/api/events/${event.id}/entries`, withdrawing, "POST", {});
  assert.equal(fresh.status, 201);
  const freshEntry = (await fresh.json()).entry;
  assert.notEqual(freshEntry._id, confirmedId);
  assert.equal(freshEntry.status, "waitlisted");
});

test("withdrawal is rejected at or after the stored registration closing time", async () => {
  const entrant = [...users.values()].find((account) => account.email === "workshop@example.com");
  const event = createEvent({ format: "Workshop" });
  const submitted = await request(`/api/events/${event.id}/entries`, entrant, "POST", {});
  const entry = entries.get((await submitted.json()).entry._id);
  settings.festivalClock = event.endsAt;

  const response = await request(
    `/api/entries/${entry.id}/withdraw`,
    entrant,
    "POST",
    {},
  );
  assert.equal(response.status, 409);
  assert.equal(entry.status, "confirmed");
});

test("registration rejects events outside the published registration window", async () => {
  const user = [...users.values()].find((account) => account.email === "workshop@example.com");
  const event = createEvent({ status: "draft" });
  const response = await request(`/api/events/${event.id}/entries`, user, "POST", {});
  assert.equal(response.status, 409);
  assert.equal(entries.size, 0);

  event.status = "published";
  settings.festivalClock = event.endsAt;
  const closed = await request(`/api/events/${event.id}/entries`, user, "POST", {});
  assert.equal(closed.status, 409);
  assert.equal(entries.size, 0);
});
