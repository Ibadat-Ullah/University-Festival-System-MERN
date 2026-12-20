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

const originals = {
  eventFindById: Event.findById,
  eventUpdateOne: Event.updateOne,
  entryExists: EventEntry.exists,
  entryFindById: EventEntry.findById,
  entryFindOne: EventEntry.findOne,
  settingsFindOne: FestivalSettings.findOne,
  notificationCreate: Notification.create,
  teamCountDocuments: Team.countDocuments,
  teamExists: Team.exists,
  teamFind: Team.find,
  teamFindById: Team.findById,
  teamFindOne: Team.findOne,
  teamSave: Team.prototype.save,
  userFindById: User.findById,
  userFindOne: User.findOne,
  invitationFind: TeamInvitation.find,
  invitationFindById: TeamInvitation.findById,
  invitationExists: TeamInvitation.exists,
  invitationCountDocuments: TeamInvitation.countDocuments,
  invitationFindOne: TeamInvitation.findOne,
  invitationFindOneAndUpdate: TeamInvitation.findOneAndUpdate,
  invitationSave: TeamInvitation.prototype.save,
  transaction: mongoose.connection.transaction,
};

const users = new Map();
const events = new Map();
const teams = new Map();
const invitations = new Map();
const notifications = new Map();
const activeEntries = new Map();
let settings;
let server;
let baseUrl;

function valueFor(document, field) {
  return field.split(".").reduce((value, part) => {
    if (Array.isArray(value)) return value.map((item) => item?.[part]);
    return value?.[part];
  }, document);
}

function valuesEqual(actual, expected) {
  if (Array.isArray(actual)) return actual.some((value) => valuesEqual(value, expected));
  if (actual == null || expected == null) return actual == null && expected == null;
  return String(actual) === String(expected);
}

function matches(document, filter = {}) {
  return Object.entries(filter).every(([field, expected]) => {
    if (field === "$or") return expected.some((condition) => matches(document, condition));
    const actual = valueFor(document, field);
    if (expected && typeof expected === "object" && !(expected instanceof Date)) {
      if ("$in" in expected) {
        return expected.$in.some((value) => valuesEqual(actual, value));
      }
      if ("$ne" in expected) return !valuesEqual(actual, expected.$ne);
    }
    return valuesEqual(actual, expected);
  });
}

class MemoryQuery {
  constructor(resolve) {
    this.resolve = resolve;
    this.sortFields = null;
    this.limitValue = Infinity;
    this.skipValue = 0;
  }

  session() {
    return this;
  }

  sort(fields) {
    this.sortFields = fields;
    return this;
  }

  limit(value) {
    this.limitValue = value;
    return this;
  }

  skip(value) {
    this.skipValue = value;
    return this;
  }

  then(onFulfilled, onRejected) {
    return Promise.resolve()
      .then(this.resolve)
      .then((result) => {
        if (Array.isArray(result)) {
          if (this.sortFields) {
            const [[field, direction]] = Object.entries(this.sortFields);
            result.sort((left, right) => {
              const a = valueFor(left, field);
              const b = valueFor(right, field);
              if (a === b) return 0;
              return (a < b ? -1 : 1) * direction;
            });
          }
          return result.slice(this.skipValue, this.skipValue + this.limitValue);
        }
        return result;
      })
      .then(onFulfilled, onRejected);
  }
}

function query(resolve) {
  return new MemoryQuery(resolve);
}

function makeUser(name, email, role = "participant") {
  const user = new User({
    name,
    email,
    password: "example-password",
    academicDivision: "A",
    role,
  });
  users.set(user.id, user);
  return user;
}

function token(user) {
  return { authorization: `Bearer ${authService.createToken(user)}` };
}

function jsonHeaders(user) {
  return {
    ...token(user),
    "content-type": "application/json",
  };
}

function request(path, user, method, body) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: jsonHeaders(user),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createTeamFor(user, eventId, name = `${user.name} Team`) {
  const response = await request("/api/teams", user, "POST", { eventId, name });
  assert.equal(response.status, 201);
  return (await response.json()).team;
}

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  mongoose.connection.transaction = (work) => work({});
  Event.findById = (id) => query(() => events.get(String(id)) || null);
  Event.updateOne = async (filter, update) => {
    const event = events.get(String(filter._id));
    const clock = settings?.festivalClock;
    if (
      !event ||
      event.status !== filter.status ||
      !clock ||
      event.startsAt > clock ||
      event.endsAt <= clock
    ) {
      return { matchedCount: 0 };
    }
    event.registrationLockVersion =
      (event.registrationLockVersion || 0) +
      update.$inc.registrationLockVersion;
    return { matchedCount: 1 };
  };
  FestivalSettings.findOne = () => query(() => settings);
  EventEntry.exists = (filter) =>
    query(() => [...activeEntries.values()].some((entry) => matches(entry, filter)));
  EventEntry.findOne = (filter) =>
    query(() => [...activeEntries.values()].find((entry) => matches(entry, filter)) || null);
  EventEntry.findById = (id) => query(() => activeEntries.get(String(id)) || null);

  User.findById = (id) => ({
    select: async () => users.get(String(id)) || null,
  });
  User.findOne = (filter) =>
    query(() => [...users.values()].find((user) => matches(user, filter)) || null);

  Team.findById = (id) => query(() => teams.get(String(id)) || null);
  Team.findOne = (filter) =>
    query(() => [...teams.values()].find((team) => matches(team, filter)) || null);
  Team.find = (filter) => query(() => [...teams.values()].filter((team) => matches(team, filter)));
  Team.countDocuments = (filter) =>
    query(() => [...teams.values()].filter((team) => matches(team, filter)).length);
  Team.exists = (filter) =>
    query(() => {
      const team = [...teams.values()].find((candidate) => matches(candidate, filter));
      return team ? { _id: team._id } : null;
    });
  Team.prototype.save = async function saveTeam() {
    await this.validate();
    this.isNew = false;
    this.$__reset();
    teams.set(this.id, this);
    return this;
  };

  TeamInvitation.findById = (id) => query(() => invitations.get(String(id)) || null);
  TeamInvitation.find = (filter) =>
    query(() => [...invitations.values()].filter((invitation) => matches(invitation, filter)));
  TeamInvitation.countDocuments = (filter) =>
    query(
      () =>
        [...invitations.values()].filter((invitation) => matches(invitation, filter)).length,
    );
  TeamInvitation.findOne = (filter) =>
    query(
      () => [...invitations.values()].find((invitation) => matches(invitation, filter)) || null,
    );
  TeamInvitation.exists = (filter) =>
    query(() => {
      const invitation = [...invitations.values()].find((candidate) =>
        matches(candidate, filter),
      );
      return invitation ? { _id: invitation._id } : null;
    });
  TeamInvitation.findOneAndUpdate = (filter, update) =>
    query(async () => {
      const invitation = [...invitations.values()].find((candidate) =>
        matches(candidate, filter),
      );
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
  Notification.create = async (records) => {
    const created = records.map((record) => new Notification(record));
    for (const notification of created) {
      await notification.validate();
      notifications.set(notification.id, notification);
    }
    return created;
  };
});

test.beforeEach(() => {
  users.clear();
  events.clear();
  teams.clear();
  invitations.clear();
  notifications.clear();
  activeEntries.clear();

  const now = new Date();
  const event = new Event({
    title: "Robotics Competition",
    eventCode: `ROB${new mongoose.Types.ObjectId().toString().slice(-8).toUpperCase()}`,
    description: "Competition for team management tests",
    format: "Competition",
    startsAt: new Date(now.getTime() - 60 * 60 * 1000),
    endsAt: new Date(now.getTime() + 60 * 60 * 1000),
    venue: "Lab",
    capacity: 10,
    feePkr: 100,
    status: "published",
    createdBy: new mongoose.Types.ObjectId(),
    festival: new mongoose.Types.ObjectId(),
  });
  events.set(event.id, event);
  settings = { festivalClock: now };
  makeUser("Captain One", "captain@example.com");
  makeUser("Captain Two", "captain2@example.com");
  makeUser("Invitee One", "invitee@example.com");
  makeUser("Invitee Two", "invitee2@example.com");
  makeUser("Invitee Three", "fifth@example.com");
  makeUser("Organizer", "organizer@example.com", "organizer");
  makeUser("Judge", "judge@example.com", "judge");
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  Event.findById = originals.eventFindById;
  Event.updateOne = originals.eventUpdateOne;
  EventEntry.exists = originals.entryExists;
  EventEntry.findById = originals.entryFindById;
  EventEntry.findOne = originals.entryFindOne;
  FestivalSettings.findOne = originals.settingsFindOne;
  Notification.create = originals.notificationCreate;
  Team.countDocuments = originals.teamCountDocuments;
  Team.exists = originals.teamExists;
  Team.find = originals.teamFind;
  Team.findById = originals.teamFindById;
  Team.findOne = originals.teamFindOne;
  TeamInvitation.countDocuments = originals.invitationCountDocuments;
  Team.prototype.save = originals.teamSave;
  User.findById = originals.userFindById;
  User.findOne = originals.userFindOne;
  TeamInvitation.find = originals.invitationFind;
  TeamInvitation.findById = originals.invitationFindById;
  TeamInvitation.exists = originals.invitationExists;
  TeamInvitation.findOne = originals.invitationFindOne;
  TeamInvitation.findOneAndUpdate = originals.invitationFindOneAndUpdate;
  TeamInvitation.prototype.save = originals.invitationSave;
  mongoose.connection.transaction = originals.transaction;
});

test("team creation requires a participant and open competition registration", async () => {
  const captain = users.get(
    [...users.values()].find((user) => user.email === "captain@example.com").id,
  );
  const event = [...events.values()][0];
  const anonymous = await fetch(`${baseUrl}/api/teams`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ eventId: event.id, name: "Anonymous Team" }),
  });
  assert.equal(anonymous.status, 401);

  for (const email of ["organizer@example.com", "judge@example.com"]) {
    const user = [...users.values()].find((account) => account.email === email);
    const denied = await request("/api/teams", user, "POST", {
      eventId: event.id,
      name: "Not Allowed",
    });
    assert.equal(denied.status, 403);
  }

  const team = await createTeamFor(captain, event.id, "Circuit Breakers");
  assert.equal(team.name, "Circuit Breakers");
  assert.equal(team.captain, captain.id);
  assert.equal(team.members.length, 1);
  assert.equal(team.members[0].participant, captain.id);

  const closedEvent = new Event({
    ...event.toObject(),
    _id: new mongoose.Types.ObjectId(),
    startsAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  events.set(closedEvent.id, closedEvent);
  const closed = await request("/api/teams", captain, "POST", {
    eventId: closedEvent.id,
    name: "Too Early",
  });
  assert.equal(closed.status, 409);

  const workshop = new Event({
    ...event.toObject(),
    _id: new mongoose.Types.ObjectId(),
    format: "Workshop",
  });
  events.set(workshop.id, workshop);
  const wrongFormat = await request("/api/teams", captain, "POST", {
    eventId: workshop.id,
    name: "Wrong Format",
  });
  assert.equal(wrongFormat.status, 409);
});

test("captains invite by normalized email and acceptance expires the recipient's other competition invitations", async () => {
  const [captain, otherCaptain, invitee] = [...users.values()].filter(
    (user) => user.role === "participant",
  );
  const event = [...events.values()][0];
  const firstTeam = await createTeamFor(captain, event.id, "Alpha");
  const otherTeam = await createTeamFor(otherCaptain, event.id, "Beta");

  const deniedInvite = await request(
    `/api/teams/${firstTeam._id}/invitations`,
    invitee,
    "POST",
    { email: "invitee@example.com" },
  );
  assert.equal(deniedInvite.status, 403);

  const sent = await request(
    `/api/teams/${firstTeam._id}/invitations`,
    captain,
    "POST",
    { email: "  Invitee@Example.com " },
  );
  assert.equal(sent.status, 201);
  const firstInvitation = (await sent.json()).invitation;
  assert.equal(firstInvitation.recipientEmail, "invitee@example.com");

  const duplicate = await request(
    `/api/teams/${firstTeam._id}/invitations`,
    captain,
    "POST",
    { email: "invitee@example.com" },
  );
  assert.equal(duplicate.status, 409);

  const secondSent = await request(
    `/api/teams/${otherTeam._id}/invitations`,
    otherCaptain,
    "POST",
    { email: "invitee@example.com" },
  );
  assert.equal(secondSent.status, 201);
  const secondInvitation = (await secondSent.json()).invitation;

  const wrongRecipient = await request(
    `/api/team-invitations/${firstInvitation._id}/accept`,
    captain,
    "POST",
    {},
  );
  assert.equal(wrongRecipient.status, 403);

  const accepted = await request(
    `/api/team-invitations/${firstInvitation._id}/accept`,
    invitee,
    "POST",
    {},
  );
  assert.equal(accepted.status, 200);
  const updatedTeam = (await accepted.json()).team;
  assert.equal(updatedTeam.members.length, 2);
  assert.equal(invitations.get(firstInvitation._id).status, "accepted");
  assert.equal(invitations.get(secondInvitation._id).status, "expired");
  assert.ok([...notifications.values()].some((notice) => notice.action === "invitation_accepted"));
  assert.ok([...notifications.values()].some((notice) => notice.action === "invitation_expired"));

  const secondAccept = await request(
    `/api/team-invitations/${secondInvitation._id}/accept`,
    invitee,
    "POST",
    {},
  );
  assert.equal(secondAccept.status, 409);

  const receivedHistory = await fetch(
    `${baseUrl}/api/team-invitations?direction=received&limit=1`,
    { headers: token(invitee) },
  );
  assert.equal(receivedHistory.status, 200);
  const historyBody = await receivedHistory.json();
  assert.equal(historyBody.invitations.length, 1);
  assert.equal(historyBody.pagination.total, 2);
  assert.equal(historyBody.pagination.pages, 2);
});

test("captains can revoke, recipients can decline, and only the current captain can revoke", async () => {
  const [captain, nextCaptain, invitee] = [...users.values()].filter(
    (user) => user.role === "participant",
  );
  const event = [...events.values()][0];
  const team = await createTeamFor(captain, event.id, "Leadership");

  const inviteResponse = await request(
    `/api/teams/${team._id}/invitations`,
    captain,
    "POST",
    { email: "invitee@example.com" },
  );
  const invitation = (await inviteResponse.json()).invitation;
  const decline = await request(
    `/api/team-invitations/${invitation._id}/decline`,
    invitee,
    "POST",
    {},
  );
  assert.equal(decline.status, 200);
  assert.equal(invitations.get(invitation._id).status, "declined");

  const nextInviteResponse = await request(
    `/api/teams/${team._id}/invitations`,
    captain,
    "POST",
    { email: "invitee2@example.com" },
  );
  const nextInvitation = (await nextInviteResponse.json()).invitation;

  const joinInvite = await request(
    `/api/teams/${team._id}/invitations`,
    captain,
    "POST",
    { email: "captain2@example.com" },
  );
  const joinRequest = (await joinInvite.json()).invitation;
  const captainJoined = await request(
    `/api/team-invitations/${joinRequest._id}/accept`,
    nextCaptain,
    "POST",
    {},
  );
  assert.equal(captainJoined.status, 200);

  const transferred = await request(
    `/api/teams/${team._id}/captain`,
    captain,
    "PATCH",
    { participantId: nextCaptain.id },
  );
  assert.equal(transferred.status, 200);
  assert.equal((await transferred.json()).team.captain, nextCaptain.id);

  const oldCaptainRevoke = await request(
    `/api/teams/${team._id}/invitations/${nextInvitation._id}/revoke`,
    captain,
    "POST",
    {},
  );
  assert.equal(oldCaptainRevoke.status, 403);

  const revoke = await request(
    `/api/teams/${team._id}/invitations/${nextInvitation._id}/revoke`,
    nextCaptain,
    "POST",
    {},
  );
  const revokeBody = await revoke.json();
  assert.equal(revoke.status, 200, JSON.stringify(revokeBody));
  assert.equal(invitations.get(nextInvitation._id).status, "revoked");
  assert.equal(invitations.get(nextInvitation._id).resolvedBy.toString(), nextCaptain.id);
});

test("members can leave unlocked teams; captain transfer is required and active entries lock the roster", async () => {
  const [captain, secondMember, thirdMember] = [...users.values()].filter(
    (user) => user.role === "participant",
  );
  const event = [...events.values()][0];
  const team = await createTeamFor(captain, event.id, "Departures");
  const firstInvite = await request(
    `/api/teams/${team._id}/invitations`,
    captain,
    "POST",
    { email: "captain2@example.com" },
  );
  const firstInvitation = (await firstInvite.json()).invitation;
  await request(`/api/team-invitations/${firstInvitation._id}/accept`, secondMember, "POST", {});
  const secondInvite = await request(
    `/api/teams/${team._id}/invitations`,
    captain,
    "POST",
    { email: "invitee@example.com" },
  );
  const secondInvitation = (await secondInvite.json()).invitation;
  await request(`/api/team-invitations/${secondInvitation._id}/accept`, thirdMember, "POST", {});

  const captainLeave = await fetch(`${baseUrl}/api/teams/${team._id}/members/me`, {
    method: "DELETE",
    headers: token(captain),
  });
  assert.equal(captainLeave.status, 409);

  const transfer = await request(`/api/teams/${team._id}/captain`, captain, "PATCH", {
    participantId: secondMember.id,
  });
  assert.equal(transfer.status, 200);
  const leave = await fetch(`${baseUrl}/api/teams/${team._id}/members/me`, {
    method: "DELETE",
    headers: token(captain),
  });
  assert.equal(leave.status, 200);
  assert.equal(teams.get(team._id).members.some((member) => member.participant.equals(captain._id)), false);

  const currentTeam = teams.get(team._id);
  activeEntries.set("active-entry", {
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    team: currentTeam._id,
    status: "confirmed",
    roster: currentTeam.members,
  });
  const blockedTransfer = await request(
    `/api/teams/${team._id}/captain`,
    secondMember,
    "PATCH",
    { participantId: thirdMember.id },
  );
  assert.equal(blockedTransfer.status, 409);
  assert.equal(teams.get(team._id).captain.toString(), secondMember.id);
});

test("a participant cannot join a second team in the same competition", async () => {
  const [captain, otherCaptain, invitee] = [...users.values()].filter(
    (user) => user.role === "participant",
  );
  const event = [...events.values()][0];
  const firstTeam = await createTeamFor(captain, event.id, "First");
  const secondTeam = await createTeamFor(otherCaptain, event.id, "Second");

  const invite = await request(
    `/api/teams/${firstTeam._id}/invitations`,
    captain,
    "POST",
    { email: "invitee@example.com" },
  );
  const firstInvitation = (await invite.json()).invitation;
  const accepted = await request(
    `/api/team-invitations/${firstInvitation._id}/accept`,
    invitee,
    "POST",
    {},
  );
  assert.equal(accepted.status, 200);

  const duplicateMembership = await request(
    `/api/teams/${secondTeam._id}/invitations`,
    otherCaptain,
    "POST",
    { email: "invitee@example.com" },
  );
  assert.equal(duplicateMembership.status, 409);

  const ownTeam = await fetch(`${baseUrl}/api/teams`, { headers: token(invitee) });
  assert.equal(ownTeam.status, 200);
  assert.equal((await ownTeam.json()).teams.length, 1);
});

test("forming a team expires the participant's pending invitations for that competition", async () => {
  const [captain, formingParticipant] = [...users.values()].filter(
    (user) => user.role === "participant",
  );
  const event = [...events.values()][0];
  const invitedTeam = await createTeamFor(captain, event.id, "Invitation Team");
  const sent = await request(
    `/api/teams/${invitedTeam._id}/invitations`,
    captain,
    "POST",
    { email: "captain2@example.com" },
  );
  const invitation = (await sent.json()).invitation;

  const formedTeam = await createTeamFor(formingParticipant, event.id, "New Team");
  assert.equal(formedTeam.captain, formingParticipant.id);
  assert.equal(invitations.get(invitation._id).status, "expired");
  assert.ok(
    [...notifications.values()].some(
      (notice) =>
        notice.invitation.toString() === invitation._id &&
        notice.action === "invitation_expired",
    ),
  );
});

test("pending invitations expire when resolution is attempted after competition closes", async () => {
  const [captain, invitee] = [...users.values()].filter(
    (user) => user.role === "participant",
  );
  const event = [...events.values()][0];
  const team = await createTeamFor(captain, event.id, "Closing Team");
  const sent = await request(
    `/api/teams/${team._id}/invitations`,
    captain,
    "POST",
    { email: invitee.email },
  );
  const invitation = (await sent.json()).invitation;

  settings.festivalClock = event.endsAt;
  const accepted = await request(
    `/api/team-invitations/${invitation._id}/accept`,
    invitee,
    "POST",
    {},
  );
  assert.equal(accepted.status, 409);
  assert.equal(invitations.get(invitation._id).status, "expired");
  assert.ok([...notifications.values()].some(
    (notice) => notice.action === "invitation_expired",
  ));
});

test("team size is capped at four accepted members including the captain", async () => {
  const participants = [...users.values()].filter((user) => user.role === "participant");
  const [captain, ...members] = participants;
  const event = [...events.values()][0];
  const team = await createTeamFor(captain, event.id, "Four Members");

  for (const member of members.slice(0, 3)) {
    const sent = await request(
      `/api/teams/${team._id}/invitations`,
      captain,
      "POST",
      { email: member.email },
    );
    assert.equal(sent.status, 201);
    const invitation = (await sent.json()).invitation;
    const accepted = await request(
      `/api/team-invitations/${invitation._id}/accept`,
      member,
      "POST",
      {},
    );
    assert.equal(accepted.status, 200);
  }

  assert.equal(teams.get(team._id).members.length, 4);
  const overCapacity = await request(
    `/api/teams/${team._id}/invitations`,
    captain,
    "POST",
    { email: "fifth@example.com" },
  );
  assert.equal(overCapacity.status, 409);
});

test("active team entries lock the exact roster and withdrawal releases the lock", async () => {
  const [captain, member] = [...users.values()].filter(
    (user) => user.role === "participant",
  );
  const event = [...events.values()][0];
  const teamResponse = await createTeamFor(captain, event.id, "Locked Team");
  const inviteResponse = await request(
    `/api/teams/${teamResponse._id}/invitations`,
    captain,
    "POST",
    { email: member.email },
  );
  const invitation = (await inviteResponse.json()).invitation;
  const accepted = await request(
    `/api/team-invitations/${invitation._id}/accept`,
    member,
    "POST",
    {},
  );
  assert.equal(accepted.status, 200);

  const team = teams.get(teamResponse._id);
  const captainSnapshot = team.members.find((item) =>
    item.participant.equals(team.captain),
  );
  const entry = new EventEntry({
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Competition",
    entrantType: "team",
    team: team._id,
    captain: team.captain,
    captainSnapshot: {
      participant: captainSnapshot.participant,
      name: captainSnapshot.name,
      email: captainSnapshot.email,
      academicDivision: captainSnapshot.academicDivision,
    },
    roster: team.members.map((item) => ({
      participant: item.participant,
      name: item.name,
      email: item.email,
      academicDivision: item.academicDivision,
    })),
    priorityDivision: captainSnapshot.academicDivision,
    status: "waitlisted",
  });
  await entry.validate();
  await assert.rejects(
    EventEntry.syncTeamLock(entry, null),
    (error) => error.statusCode === 409,
  );
  const session = { inTransaction: () => true };
  await EventEntry.syncTeamLock(entry, session);
  assert.equal(team.rosterLocked, true);
  assert.equal(team.lockedByEntry.toString(), entry.id);

  const persistedEntry = new EventEntry({
    ...entry.toObject(),
    _id: entry._id,
    status: "waitlisted",
  });
  persistedEntry.isNew = false;
  persistedEntry.$__reset();
  activeEntries.set(entry.id, persistedEntry);

  entry.isNew = false;
  entry.$__reset();
  entry.status = "withdrawn";
  entry.withdrawal = {
    actor: captain._id,
    at: new Date(),
    reason: "",
  };
  await EventEntry.syncTeamLock(entry, session);
  assert.equal(team.rosterLocked, false);
  assert.equal(team.lockedByEntry, null);
});
