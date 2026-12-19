const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");
const EventEntry = require("../src/models/EventEntry");
const Notification = require("../src/models/Notification");
const Team = require("../src/models/Team");
const TeamInvitation = require("../src/models/TeamInvitation");

function id() {
  return new mongoose.Types.ObjectId();
}

function member(overrides = {}) {
  return {
    participant: id(),
    name: "Festival Participant",
    email: "participant@example.com",
    university: "Example University",
    academicDivision: "A",
    ...overrides,
  };
}

function workshopEntry(overrides = {}) {
  const entrant = member();
  return new EventEntry({
    event: id(),
    eventCode: "EVTWORKSHOP01",
    eventFormat: "Workshop",
    entrantType: "individual",
    roster: [entrant],
    priorityDivision: entrant.academicDivision,
    status: "waitlisted",
    ...overrides,
  });
}

function teamEntry(overrides = {}) {
  const captain = member({ academicDivision: "B" });
  const teammate = member({ academicDivision: "A" });
  return new EventEntry({
    event: id(),
    eventCode: "EVTCOMPETITION01",
    eventFormat: "Competition",
    entrantType: "team",
    team: id(),
    captain: captain.participant,
    captainSnapshot: {
      participant: captain.participant,
      name: captain.name,
      email: captain.email,
      academicDivision: captain.academicDivision,
    },
    roster: [captain, teammate],
    priorityDivision: captain.academicDivision,
    status: "confirmed",
    confirmedAt: new Date("2027-06-01T10:00:00.000Z"),
    ...overrides,
  });
}

function team(overrides = {}) {
  const captain = member();
  return new Team({
    event: id(),
    eventCode: "EVTCOMPETITION01",
    name: "Robotics Team",
    captain: captain.participant,
    members: [captain],
    ...overrides,
  });
}

function invitation(overrides = {}) {
  const sender = id();
  const recipient = id();
  return new TeamInvitation({
    team: id(),
    event: id(),
    eventCode: "EVTCOMPETITION01",
    teamName: "Robotics Team",
    sender,
    senderName: "Team Captain",
    senderEmail: "captain@example.com",
    recipient,
    recipientName: "Invited Participant",
    recipientEmail: "invitee@example.com",
    ...overrides,
  });
}

function notification(overrides = {}) {
  return new Notification({
    recipient: id(),
    event: id(),
    eventCode: "EVTWORKSHOP01",
    action: "entry_waitlisted",
    entry: id(),
    dedupeKey: `entry:${id()}:waitlisted:${id()}`,
    ...overrides,
  });
}

function namedIndex(schema, name) {
  return schema.indexes().find(([, options]) => options.name === name);
}

test("workshop entries preserve the entrant snapshot and derive active-member keys", async () => {
  const entry = workshopEntry();
  await entry.validate();

  assert.equal(entry.roster.length, 1);
  assert.equal(entry.activeParticipantIds[0].toString(), entry.roster[0].participant.toString());
  assert.equal(entry.submittedAt instanceof Date, true);
  assert.equal(entry.eventCode, "EVTWORKSHOP01");
  assert.equal(entry.captain, null);
});

test("competition entries require a two-to-four-person roster and recorded captain", async () => {
  const entry = teamEntry();
  await entry.validate();
  assert.equal(
    entry.activeTeam.toString(),
    entry.team.toString(),
  );
  assert.equal(entry.activeParticipantIds.length, 2);

  const invalidCases = [
    teamEntry({ roster: [member()] }),
    teamEntry({ roster: [member(), member(), member(), member(), member()] }),
    teamEntry({ captain: id() }),
    teamEntry({ captainSnapshot: null }),
    teamEntry({ team: null }),
    teamEntry({ priorityDivision: "A" }),
    teamEntry({ eventFormat: "Workshop" }),
    teamEntry({ entrantType: "individual" }),
  ];

  for (const invalidEntry of invalidCases) {
    await assert.rejects(invalidEntry.validate());
  }
});

test("entries reject duplicate roster members and mismatched individual formats", async () => {
  const duplicateMember = member();
  await assert.rejects(
    workshopEntry({ roster: [duplicateMember, duplicateMember] }).validate(),
  );
  await assert.rejects(
    workshopEntry({ eventFormat: "Competition" }).validate(),
  );
  await assert.rejects(
    workshopEntry({ priorityDivision: "C" }).validate(),
  );
});

test("entry transition fields retain confirmation and require withdrawal or expiry metadata", async () => {
  const confirmed = teamEntry();
  await confirmed.validate();

  const withdrawn = teamEntry({
    status: "withdrawn",
    withdrawal: {
      actor: id(),
      reason: "Schedule conflict",
      at: new Date("2027-06-02T10:00:00.000Z"),
    },
  });
  await withdrawn.validate();
  assert.equal(withdrawn.confirmedAt.toISOString(), "2027-06-01T10:00:00.000Z");
  assert.equal(withdrawn.activeParticipantIds, undefined);
  assert.equal(withdrawn.activeTeam, undefined);

  await assert.rejects(
    teamEntry({ confirmedAt: null }).validate(),
  );
  await assert.rejects(
    teamEntry({ status: "waitlisted" }).validate(),
  );
  await assert.rejects(
    teamEntry({ status: "withdrawn" }).validate(),
  );
  await assert.rejects(
    workshopEntry({ status: "expired" }).validate(),
  );
  await assert.rejects(
    workshopEntry({
      status: "expired",
      expiredAt: new Date("2027-06-02T10:00:00.000Z"),
      confirmedAt: new Date("2027-06-01T10:00:00.000Z"),
    }).validate(),
  );
});

test("active entry indexes prevent a participant or team from holding duplicate event entries", () => {
  const [participantIndex, participantOptions] = namedIndex(
    EventEntry.schema,
    "unique_active_event_participant",
  );
  const [teamIndex, teamOptions] = namedIndex(
    EventEntry.schema,
    "unique_active_team_entry",
  );

  assert.deepEqual(participantIndex, { event: 1, activeParticipantIds: 1 });
  assert.equal(participantOptions.unique, true);
  assert.deepEqual(participantOptions.partialFilterExpression, {
    activeParticipantIds: { $exists: true },
  });
  assert.deepEqual(teamIndex, { event: 1, activeTeam: 1 });
  assert.equal(teamOptions.unique, true);
});

test("teams validate roster, captain, lock state, and competition membership index", async () => {
  const validTeam = team();
  await validTeam.validate();
  assert.equal(
    validTeam.activeMemberIds[0].toString(),
    validTeam.captain.toString(),
  );

  const locked = team({
    rosterLocked: true,
    lockedByEntry: id(),
  });
  await locked.validate();
  locked.isNew = false;
  locked.members.push(member());
  await assert.rejects(locked.validate());

  const invalidCases = [
    team({ members: [] }),
    team({ members: [member(), member(), member(), member(), member()] }),
    team({ captain: id() }),
    team({
      members: [
        member({ participant: new mongoose.Types.ObjectId("64c13ab08edf48a008793cac") }),
        member({ participant: new mongoose.Types.ObjectId("64c13ab08edf48a008793cac") }),
      ],
      captain: new mongoose.Types.ObjectId("64c13ab08edf48a008793cac"),
    }),
    team({ rosterLocked: true }),
    team({ lockedByEntry: id() }),
  ];

  for (const invalidTeam of invalidCases) {
    await assert.rejects(invalidTeam.validate());
  }

  const [keys, options] = namedIndex(
    Team.schema,
    "unique_competition_team_membership",
  );
  assert.deepEqual(keys, { event: 1, activeMemberIds: 1 });
  assert.equal(options.unique, true);
});

test("invitations normalize email and preserve resolved outcome metadata", async () => {
  const pending = invitation({ recipientEmail: "  Invitee@Example.COM " });
  await pending.validate();
  assert.equal(pending.recipientEmail, "invitee@example.com");
  assert.equal(pending.status, "pending");

  const accepted = invitation({
    status: "accepted",
    resolvedAt: new Date("2027-06-01T10:00:00.000Z"),
  });
  accepted.resolvedBy = accepted.recipient;
  await accepted.validate();

  const declined = invitation({
    status: "declined",
    resolvedAt: new Date("2027-06-01T10:00:00.000Z"),
  });
  declined.resolvedBy = declined.recipient;
  await declined.validate();

  const revoked = invitation({
    status: "revoked",
    resolvedAt: new Date("2027-06-01T10:00:00.000Z"),
  });
  revoked.resolvedBy = id();
  await revoked.validate();

  const expired = invitation({
    status: "expired",
    resolvedAt: new Date("2027-06-01T10:00:00.000Z"),
  });
  await expired.validate();

  const invalidCases = [
    invitation({ sender: id(), recipient: undefined }),
    invitation({ sender: id(), recipient: null }),
    (() => {
      const selfInvitation = invitation();
      selfInvitation.recipient = selfInvitation.sender;
      return selfInvitation;
    })(),
    invitation({ status: "accepted", resolvedAt: new Date() }),
    invitation({
      status: "declined",
      resolvedAt: new Date(),
      resolvedBy: id(),
    }),
    invitation({
      status: "revoked",
      resolvedAt: new Date(),
    }),
    invitation({ status: "expired" }),
  ];
  for (const invalidInvitation of invalidCases) {
    await assert.rejects(invalidInvitation.validate());
  }

  const [keys, options] = namedIndex(
    TeamInvitation.schema,
    "one_pending_invitation_per_team_recipient",
  );
  assert.deepEqual(keys, { team: 1, recipient: 1 });
  assert.equal(options.unique, true);
  assert.deepEqual(options.partialFilterExpression, { status: "pending" });
});

test("notifications require a recipient, event context, action, dedupe key, and related record", async () => {
  const validNotification = notification();
  await validNotification.validate();
  assert.equal(validNotification.readAt, null);

  const teamNotice = notification({
    action: "invitation_received",
    entry: null,
    team: id(),
    teamName: "Robotics Team",
    invitation: id(),
  });
  await teamNotice.validate();

  for (const invalidNotification of [
    notification({ action: "unknown_action" }),
    notification({ dedupeKey: "" }),
    notification({ entry: null }),
    notification({ team: id(), teamName: "" }),
  ]) {
    await assert.rejects(invalidNotification.validate());
  }

  const [keys, options] = namedIndex(
    Notification.schema,
    "unique_notification_transition",
  );
  assert.deepEqual(keys, { dedupeKey: 1 });
  assert.equal(options.unique, true);
});

test("new models declare their existing User and Event relationships", () => {
  assert.equal(EventEntry.schema.path("event").options.ref, "Event");
  assert.equal(EventEntry.schema.path("roster.0.participant").options.ref, "User");
  assert.equal(Team.schema.path("event").options.ref, "Event");
  assert.equal(Team.schema.path("captain").options.ref, "User");
  assert.equal(TeamInvitation.schema.path("sender").options.ref, "User");
  assert.equal(TeamInvitation.schema.path("recipient").options.ref, "User");
  assert.equal(Notification.schema.path("recipient").options.ref, "User");
  assert.equal(Notification.schema.path("event").options.ref, "Event");
});
