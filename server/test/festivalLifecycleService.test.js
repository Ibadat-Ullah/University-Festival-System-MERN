const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const Event = require("../src/models/Event");
const EventEntry = require("../src/models/EventEntry");
const FestivalSettings = require("../src/models/FestivalSettings");
const Invoice = require("../src/models/Invoice");
const AuditRecord = require("../src/models/AuditRecord");
const Notification = require("../src/models/Notification");
const Team = require("../src/models/Team");
const TeamInvitation = require("../src/models/TeamInvitation");
const User = require("../src/models/User");
const lifecycleService = require("../src/services/festivalLifecycleService");
const waitlistService = require("../src/services/waitlistService");

const originals = {
  eventFind: Event.find,
  eventUpdateOne: Event.updateOne,
  entryCountDocuments: EventEntry.countDocuments,
  entryFind: EventEntry.find,
  entryFindById: EventEntry.findById,
  entrySave: EventEntry.prototype.save,
  invoiceFindOne: Invoice.findOne,
  invoiceCreate: Invoice.create,
  settingsFindOne: FestivalSettings.findOne,
  settingsFindById: FestivalSettings.findById,
  settingsFindOneAndUpdate: FestivalSettings.findOneAndUpdate,
  settingsUpdateOne: FestivalSettings.updateOne,
  notificationCreate: Notification.create,
  auditCreate: AuditRecord.create,
  teamFindById: Team.findById,
  teamFindOne: Team.findOne,
  teamSave: Team.prototype.save,
  invitationFind: TeamInvitation.find,
  invitationFindOneAndUpdate: TeamInvitation.findOneAndUpdate,
  userUpdateOne: User.updateOne,
};

const users = new Map();
const events = new Map();
const entries = new Map();
const entryStatuses = new Map();
const teams = new Map();
const invitations = new Map();
const notifications = new Map();
const invoices = new Map();
const auditRecords = new Map();
let settings;

function valueFor(document, field) {
  return field.split(".").reduce((value, part) => {
    if (Array.isArray(value)) return value.map((item) => item?.[part]);
    return value?.[part];
  }, document);
}

function equal(actual, expected) {
  if (Array.isArray(actual)) return actual.some((value) => equal(value, expected));
  if (actual == null || expected == null) return actual == null && expected == null;
  return String(actual) === String(expected);
}

function matches(document, filter = {}) {
  return Object.entries(filter).every(([field, expected]) => {
    if (field === "$or") return expected.some((condition) => matches(document, condition));
    const actual = valueFor(document, field);
    if (
      expected &&
      typeof expected === "object" &&
      !(expected instanceof Date) &&
      !mongoose.isValidObjectId(expected)
    ) {
      if ("$in" in expected) {
        return expected.$in.some((candidate) => equal(actual, candidate));
      }
      if ("$lte" in expected && !(actual <= expected.$lte)) return false;
      if ("$lt" in expected && !(actual < expected.$lt)) return false;
      if ("$gte" in expected && !(actual >= expected.$gte)) return false;
      if ("$gt" in expected && !(actual > expected.$gt)) return false;
      if ("$ne" in expected && equal(actual, expected.$ne)) return false;
      return true;
    }
    return equal(actual, expected);
  });
}

function compare(left, right) {
  if (left instanceof Date) return left.getTime() - right.getTime();
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

class MemoryQuery {
  constructor(resolve) {
    this.resolve = resolve;
    this.sortFields = null;
  }

  session() {
    return this;
  }

  sort(fields) {
    this.sortFields = fields;
    return this;
  }

  then(onFulfilled, onRejected) {
    return Promise.resolve()
      .then(() =>
        typeof this.resolve === "function" ? this.resolve() : this.resolve,
      )
      .then((result) => {
        if (Array.isArray(result) && this.sortFields) {
          result.sort((left, right) => {
            for (const [field, direction] of Object.entries(this.sortFields)) {
              const difference = compare(valueFor(left, field), valueFor(right, field));
              if (difference) return difference * direction;
            }
            return 0;
          });
        }
        return result;
      })
      .then(onFulfilled, onRejected);
  }
}

function query(resolve) {
  return new MemoryQuery(resolve);
}

function participant(name, division = "A") {
  const user = new User({
    name,
    email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.com`,
    password: "example-password",
    academicDivision: division,
    role: "participant",
  });
  users.set(user.id, user);
  return user;
}

function makeEvent({
  code,
  format = "Workshop",
  capacity = 1,
  endsAt,
  feePkr = 0,
}) {
  const startsAt = new Date("2027-06-01T10:00:00.000Z");
  const event = new Event({
    eventCode: code,
    title: code,
    description: "Lifecycle event",
    format,
    startsAt,
    endsAt,
    venue: "Hall",
    capacity,
    feePkr,
    status: "published",
    createdBy: new mongoose.Types.ObjectId(),
    festival: settings._id,
  });
  events.set(event.id, event);
  return event;
}

async function addEntry({ event, roster, status, team, captain, submittedAt }) {
  const entry = new EventEntry({
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: event.format,
    entrantType: team ? "team" : "individual",
    team: team?._id || null,
    captain: captain?._id || null,
    ...(team
      ? {
          captainSnapshot: {
            participant: captain._id,
            name: captain.name,
            email: captain.email,
            academicDivision: captain.academicDivision,
          },
        }
      : {}),
    roster,
    priorityDivision: team ? captain.academicDivision : roster[0].academicDivision,
    submittedAt,
    status,
    confirmedAt: status === "confirmed" ? new Date("2027-06-01T10:01:00Z") : null,
  });
  await entry.validate();
  entry.isNew = false;
  entry.$__reset();
  entries.set(entry.id, entry);
  entryStatuses.set(entry.id, status);
  return entry;
}

function session() {
  return { inTransaction: () => true };
}

test.before(() => {
  Event.find = (filter) =>
    query([...events.values()].filter((event) => matches(event, filter)));
  Event.updateOne = (filter, update) =>
    query(() => {
      const event = [...events.values()].find((item) => matches(item, filter));
      if (!event) return { matchedCount: 0 };
      event.registrationLockVersion =
        (event.registrationLockVersion || 0) +
        update.$inc.registrationLockVersion;
      return { matchedCount: 1 };
    });

  FestivalSettings.findOne = () => query(settings);
  FestivalSettings.findById = () => query(settings);
  FestivalSettings.findOneAndUpdate = (filter, update) =>
    query(() => {
      if (!matches(settings, filter)) return null;
      if (update.$inc) {
        settings.registrationLockVersion =
          (settings.registrationLockVersion || 0) +
          update.$inc.registrationLockVersion;
      }
      if (update.$set) settings.set(update.$set);
      return settings;
    });
  FestivalSettings.updateOne = (filter, update) =>
    query(() => {
      if (!matches(settings, filter)) return { matchedCount: 0 };
      settings.registrationLockVersion =
        (settings.registrationLockVersion || 0) +
        update.$inc.registrationLockVersion;
      return { matchedCount: 1 };
    });

  User.updateOne = (filter, update) =>
    query(() => {
      const user = [...users.values()].find((item) => matches(item, filter));
      if (!user) return { matchedCount: 0 };
      user.registrationLockVersion =
        (user.registrationLockVersion || 0) +
        update.$inc.registrationLockVersion;
      return { matchedCount: 1 };
    });

  EventEntry.find = (filter) =>
    query([...entries.values()].filter((entry) => matches(entry, filter)));
  EventEntry.findById = (id) =>
    query(() => {
      const current = entries.get(String(id));
      if (!current) return null;
      const previous = new EventEntry({
        ...current.toObject(),
        status: entryStatuses.get(String(id)),
      });
      previous.isNew = false;
      previous.$__reset();
      return previous;
    });
  EventEntry.countDocuments = (filter) =>
    query([...entries.values()].filter((entry) => matches(entry, filter)).length);
  Invoice.findOne = (filter) =>
    query(
      () =>
        [...invoices.values()].find((invoice) =>
          matches(invoice, filter),
        ) || null,
    );
  Invoice.create = async (documents) => {
    const created = [];
    for (const document of documents) {
      const invoice = new Invoice(document);
      await invoice.validate();
      invoices.set(invoice.id, invoice);
      created.push(invoice);
    }
    return created;
  };
  EventEntry.prototype.save = async function saveEntry(options = {}) {
    const previousStatus = entryStatuses.get(this.id);
    await this.validate();
    await EventEntry.syncTeamLock(this, options.session);
    this.isNew = false;
    this.$__reset();
    entries.set(this.id, this);
    entryStatuses.set(this.id, this.status);
    if (
      ["confirmed", "waitlisted"].includes(previousStatus) &&
      !["confirmed", "waitlisted"].includes(this.status)
    ) {
      await waitlistService.settleWaitlistsInSession(options.session);
    }
    return this;
  };

  Team.findById = (id) => query(teams.get(String(id)) || null);
  Team.findOne = (filter) =>
    query([...teams.values()].find((team) => matches(team, filter)) || null);
  Team.prototype.save = async function saveTeam() {
    await this.validate();
    this.isNew = false;
    this.$__reset();
    teams.set(this.id, this);
    return this;
  };

  TeamInvitation.find = (filter) =>
    query([...invitations.values()].filter((item) => matches(item, filter)));
  TeamInvitation.findOneAndUpdate = (filter, update) =>
    query(async () => {
      const invitation = [...invitations.values()].find((item) =>
        matches(item, filter),
      );
      if (!invitation) return null;
      invitation.set(update.$set);
      await invitation.validate();
      return invitation;
    });

  Notification.create = async (documents) => {
    const created = documents.map((document) => new Notification(document));
    for (const notice of created) {
      await notice.validate();
      notifications.set(notice.id, notice);
    }
    return created;
  };
  AuditRecord.create = async (documents) => {
    const created = documents.map((document) => new AuditRecord(document));
    for (const audit of created) {
      await audit.validate();
      auditRecords.set(audit.id, audit);
    }
    return created;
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
  invoices.clear();
  auditRecords.clear();
  settings = new FestivalSettings({
    festivalName: "Lifecycle Test",
    festivalStartDate: "2027-06-01",
    festivalEndDate: "2027-06-03",
    festivalClock: new Date("2027-06-01T10:00:00.000Z"),
  });
});

test.after(() => {
  Event.find = originals.eventFind;
  Event.updateOne = originals.eventUpdateOne;
  EventEntry.countDocuments = originals.entryCountDocuments;
  EventEntry.find = originals.entryFind;
  EventEntry.findById = originals.entryFindById;
  EventEntry.prototype.save = originals.entrySave;
  Invoice.findOne = originals.invoiceFindOne;
  Invoice.create = originals.invoiceCreate;
  FestivalSettings.findOne = originals.settingsFindOne;
  FestivalSettings.findById = originals.settingsFindById;
  FestivalSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
  FestivalSettings.updateOne = originals.settingsUpdateOne;
  Notification.create = originals.notificationCreate;
  AuditRecord.create = originals.auditCreate;
  Team.findById = originals.teamFindById;
  Team.findOne = originals.teamFindOne;
  Team.prototype.save = originals.teamSave;
  TeamInvitation.find = originals.invitationFind;
  TeamInvitation.findOneAndUpdate = originals.invitationFindOneAndUpdate;
  User.updateOne = originals.userUpdateOne;
});

test("clock crossings expire waitlists and invitations, unlock teams, promote still-open claims, and preserve confirmations", async () => {
  const captain = participant("Closing Captain", "A");
  const teammate = participant("Closing Member", "B");
  const invitee = participant("Closing Invitee", "C");
  const occupant = participant("Event Occupant");
  const promoted = participant("Promoted Entrant", "B");
  const expired = participant("Expired Entrant", "C");
  const confirmed = participant("Confirmed Entrant", "A");

  const closeFirst = new Date("2027-06-01T10:10:00.000Z");
  const closeSecond = new Date("2027-06-01T10:20:00.000Z");
  const competition = makeEvent({
    code: "COMP1",
    format: "Competition",
    capacity: 2,
    endsAt: closeFirst,
  });
  const laterWorkshop = makeEvent({
    code: "WORK1",
    capacity: 3,
    endsAt: closeSecond,
  });

  const team = new Team({
    event: competition._id,
    eventCode: competition.eventCode,
    name: "Closing Team",
    captain: captain._id,
    members: [captain, teammate].map((member) => ({
      participant: member._id,
      name: member.name,
      email: member.email,
      academicDivision: member.academicDivision,
    })),
    rosterLocked: true,
    lockedByEntry: new mongoose.Types.ObjectId(),
  });
  await team.validate();
  team.isNew = false;
  team.$__reset();
  teams.set(team.id, team);

  const teamEntry = await addEntry({
    event: competition,
    team,
    captain,
    roster: team.members.map((member) => ({
      participant: member.participant,
      name: member.name,
      email: member.email,
      academicDivision: member.academicDivision,
    })),
    status: "waitlisted",
    submittedAt: new Date("2027-06-01T10:01:00.000Z"),
  });
  team.lockedByEntry = teamEntry._id;
  const teamInvitation = new TeamInvitation({
    team: team._id,
    event: competition._id,
    eventCode: competition.eventCode,
    teamName: team.name,
    sender: captain._id,
    senderName: captain.name,
    senderEmail: captain.email,
    recipient: invitee._id,
    recipientName: invitee.name,
    recipientEmail: invitee.email,
  });
  await teamInvitation.validate();
  invitations.set(teamInvitation.id, teamInvitation);

  const occupantEntry = await addEntry({
    event: laterWorkshop,
    roster: [{
      participant: occupant._id,
      name: occupant.name,
      email: occupant.email,
      academicDivision: occupant.academicDivision,
    }],
    status: "confirmed",
    submittedAt: new Date("2027-06-01T10:01:00.000Z"),
  });
  const promotedEntry = await addEntry({
    event: laterWorkshop,
    roster: [{
      participant: promoted._id,
      name: promoted.name,
      email: promoted.email,
      academicDivision: promoted.academicDivision,
    }],
    status: "waitlisted",
    submittedAt: new Date("2027-06-01T10:02:00.000Z"),
  });
  const expiredEntry = await addEntry({
    event: laterWorkshop,
    roster: [{
      participant: expired._id,
      name: expired.name,
      email: expired.email,
      academicDivision: expired.academicDivision,
    }],
    status: "waitlisted",
    submittedAt: new Date("2027-06-01T10:03:00.000Z"),
  });
  const confirmedEntry = await addEntry({
    event: laterWorkshop,
    roster: [{
      participant: confirmed._id,
      name: confirmed.name,
      email: confirmed.email,
      academicDivision: confirmed.academicDivision,
    }],
    status: "confirmed",
    submittedAt: new Date("2027-06-01T10:04:00.000Z"),
  });
  const confirmedAt = confirmedEntry.confirmedAt.getTime();

  const nextClock = new Date("2027-06-01T10:30:00.000Z");
  const result = await lifecycleService.advanceFestivalClock(
    settings.festivalClock,
    nextClock,
    new mongoose.Types.ObjectId(),
    session(),
  );

  assert.equal(result.festivalClock.getTime(), nextClock.getTime());
  assert.equal(teamEntry.status, "expired");
  assert.equal(teamEntry.expiredAt.getTime(), closeFirst.getTime());
  assert.equal(team.rosterLocked, false);
  assert.equal(team.lockedByEntry, null);
  assert.equal(teamInvitation.status, "expired");
  assert.equal(teamInvitation.resolvedAt.getTime(), closeFirst.getTime());
  assert.equal(promotedEntry.status, "confirmed");
  assert.equal(promotedEntry.confirmedAt instanceof Date, true);
  const promotedInvoice = [...invoices.values()].find(
    (invoice) => String(invoice.entry) === String(promotedEntry._id),
  );
  assert.ok(promotedInvoice);
  assert.equal(
    promotedInvoice.confirmedAt.getTime(),
    promotedEntry.confirmedAt.getTime(),
  );
  assert.equal(promotedInvoice.status, "settled");
  assert.equal(expiredEntry.status, "expired");
  assert.equal(expiredEntry.expiredAt.getTime(), closeSecond.getTime());
  assert.equal(confirmedEntry.status, "confirmed");
  assert.equal(confirmedEntry.confirmedAt.getTime(), confirmedAt);
  assert.equal(occupantEntry.status, "confirmed");
  assert.ok(
    [...notifications.values()].some(
      (notice) =>
        notice.action === "waitlist_expired" &&
        notice.entry.equals(teamEntry._id) &&
        notice.teamName === team.name &&
        notice.createdAt.getTime() === closeFirst.getTime(),
    ),
  );
  assert.ok(
    [...notifications.values()].some(
      (notice) =>
        notice.action === "invitation_expired" &&
        notice.invitation.equals(teamInvitation._id) &&
        notice.createdAt.getTime() === closeFirst.getTime(),
    ),
  );
  const systemExpires = [...auditRecords.values()].filter(
    (audit) =>
      audit.action === "waitlist_expired" ||
      audit.action === "invitation_expired",
  );
  assert.ok(systemExpires.length >= 2);
  assert.ok(systemExpires.every((audit) => audit.actorType === "system"));
  assert.ok(systemExpires.every((audit) => audit.actor == null));
  assert.ok(
    [...notifications.values()].some(
      (notice) =>
        notice.action === "entry_promoted" &&
        notice.entry.equals(promotedEntry._id),
    ),
  );
});

test("clock changes do not expire entries when no event closing time is crossed", async () => {
  const captain = participant("Future Captain");
  const event = makeEvent({
    code: "FUTURE1",
    endsAt: new Date("2027-06-01T10:20:00.000Z"),
  });
  const waiting = await addEntry({
    event,
    roster: [{
      participant: captain._id,
      name: captain.name,
      email: captain.email,
      academicDivision: captain.academicDivision,
    }],
    status: "waitlisted",
    submittedAt: new Date("2027-06-01T10:01:00.000Z"),
  });

  const nextClock = new Date("2027-06-01T10:10:00.000Z");
  await lifecycleService.advanceFestivalClock(
    settings.festivalClock,
    nextClock,
    new mongoose.Types.ObjectId(),
    session(),
  );
  assert.equal(settings.festivalClock.getTime(), nextClock.getTime());
  assert.equal(waiting.status, "waitlisted");
  assert.equal(notifications.size, 0);
});
