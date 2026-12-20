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
const User = require("../src/models/User");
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
  settingsUpdateOne: FestivalSettings.updateOne,
  notificationCreate: Notification.create,
  auditCreate: AuditRecord.create,
  teamFindById: Team.findById,
  teamFindOne: Team.findOne,
  teamSave: Team.prototype.save,
  userUpdateOne: User.updateOne,
  transaction: mongoose.connection.transaction,
  readyState: mongoose.connection.readyState,
};

const users = new Map();
const events = new Map();
const entries = new Map();
const persistedStatuses = new Map();
const teams = new Map();
const notifications = new Map();
const invoices = new Map();
const auditRecords = new Map();
const clock = new Date("2027-06-01T10:00:00.000Z");
let settings;
let transactionTail = Promise.resolve();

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

function compareValues(left, right) {
  if (left instanceof Date) return left.getTime() - right.getTime();
  if (mongoose.isValidObjectId(left) && mongoose.isValidObjectId(right)) {
    return String(left).localeCompare(String(right));
  }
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

  select() {
    return this;
  }

  sort(fields) {
    this.sortFields = fields;
    return this;
  }

  then(onFulfilled, onRejected) {
    return Promise.resolve()
      .then(this.resolve)
      .then((result) => {
        if (Array.isArray(result) && this.sortFields) {
          result.sort((left, right) => {
            for (const [field, direction] of Object.entries(this.sortFields)) {
              const difference = compareValues(valueFor(left, field), valueFor(right, field));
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

function createParticipant(name, division = "A") {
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

function createEvent({
  eventCode,
  feePkr = 0,
  capacity = 1,
  startsAt,
  endsAt,
  format = "Workshop",
} = {}) {
  const event = new Event({
    eventCode,
    title: `Event ${eventCode}`,
    description: "Waitlist test event",
    format,
    startsAt: startsAt || new Date("2027-06-01T09:00:00.000Z"),
    endsAt: endsAt || new Date("2027-06-01T11:00:00.000Z"),
    venue: "Lab",
    capacity,
    feePkr,
    status: "published",
    createdBy: new mongoose.Types.ObjectId(),
    festival: settings._id,
  });
  events.set(event.id, event);
  return event;
}

async function addEntry({
  event,
  participant,
  priorityDivision = participant.academicDivision,
  submittedAt,
  status = "waitlisted",
  confirmedAt,
  team,
  roster,
  captain,
}) {
  const entryRoster = roster || [
    {
      participant: participant._id,
      name: participant.name,
      email: participant.email,
      academicDivision: participant.academicDivision,
    },
  ];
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
    roster: entryRoster,
    priorityDivision,
    submittedAt,
    status,
    confirmedAt: status === "confirmed" ? confirmedAt || new Date(clock) : null,
  });
  await entry.validate();
  entry.isNew = false;
  entry.$__reset();
  entries.set(entry.id, entry);
  persistedStatuses.set(entry.id, status);
  return entry;
}

function activeSession() {
  return { inTransaction: () => true };
}

test.before(() => {
  mongoose.connection.readyState = 1;
  mongoose.connection.transaction = (work) => {
    const result = transactionTail.then(() => work(activeSession()));
    transactionTail = result.catch(() => {});
    return result;
  };

  Event.find = (filter) =>
    query(() => [...events.values()].filter((event) => matches(event, filter)));
  Event.updateOne = (filter, update) =>
    query(() => {
      const event = [...events.values()].find((candidate) => matches(candidate, filter));
      if (!event) return { matchedCount: 0 };
      event.registrationLockVersion =
        (event.registrationLockVersion || 0) + update.$inc.registrationLockVersion;
      return { matchedCount: 1 };
    });

  FestivalSettings.findOne = () => query(() => settings);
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
      const user = [...users.values()].find((candidate) => matches(candidate, filter));
      if (!user) return { matchedCount: 0 };
      user.registrationLockVersion =
        (user.registrationLockVersion || 0) + update.$inc.registrationLockVersion;
      return { matchedCount: 1 };
    });

  EventEntry.find = (filter) =>
    query(() => [...entries.values()].filter((entry) => matches(entry, filter)));
  EventEntry.findById = (id) =>
    query(() => {
      const current = entries.get(String(id));
      if (!current) return null;
      const previous = new EventEntry({
        ...current.toObject(),
        status: persistedStatuses.get(String(id)),
      });
      previous.isNew = false;
      previous.$__reset();
      return previous;
    });
  EventEntry.countDocuments = (filter) =>
    query(() => [...entries.values()].filter((entry) => matches(entry, filter)).length);
  Invoice.findOne = (filter) =>
    query(() =>
      [...invoices.values()].find((invoice) => matches(invoice, filter)) || null,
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
    const previous = entries.get(this.id);
    const priorStatus = persistedStatuses.get(this.id) || previous?.status;
    await this.validate();
    await EventEntry.syncTeamLock(this, options.session);
    this.isNew = false;
    this.$__reset();
    entries.set(this.id, this);
    persistedStatuses.set(this.id, this.status);
    this.$locals.previousStatus = priorStatus;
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

  Notification.create = async (documents) => {
    const created = documents.map((document) => new Notification(document));
    for (const notification of created) {
      await notification.validate();
      notifications.set(notification.id, notification);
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
  persistedStatuses.clear();
  teams.clear();
  notifications.clear();
  invoices.clear();
  auditRecords.clear();
  transactionTail = Promise.resolve();
  settings = new FestivalSettings({
    festivalName: "Waitlist Test Festival",
    festivalStartDate: "2027-06-01",
    festivalEndDate: "2027-06-03",
    festivalClock: new Date(clock),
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
  FestivalSettings.updateOne = originals.settingsUpdateOne;
  Notification.create = originals.notificationCreate;
  AuditRecord.create = originals.auditCreate;
  Team.findById = originals.teamFindById;
  Team.findOne = originals.teamFindOne;
  Team.prototype.save = originals.teamSave;
  User.updateOne = originals.userUpdateOne;
  mongoose.connection.transaction = originals.transaction;
  mongoose.connection.readyState = originals.readyState;
});

test("promotions order events by fee descending, then event code as text ascending", async () => {
  const entrantA = createParticipant("Entrant A");
  const entrantB = createParticipant("Entrant B");
  const entrantC = createParticipant("Entrant C");
  const existing = createParticipant("Existing");
  const lowerFeeLaterCode = createEvent({
    eventCode: "EVT2",
    feePkr: 500,
    capacity: 2,
  });
  const lowerFeeEarlierCode = createEvent({
    eventCode: "EVT10",
    feePkr: 500,
    capacity: 2,
  });
  const higherFee = createEvent({
    eventCode: "EVT99",
    feePkr: 900,
    capacity: 2,
  });

  const existingEntries = await Promise.all([
    addEntry({ event: lowerFeeLaterCode, participant: existing, status: "confirmed" }),
    addEntry({ event: lowerFeeEarlierCode, participant: existing, status: "confirmed" }),
    addEntry({ event: higherFee, participant: existing, status: "confirmed" }),
  ]);
  const queueEntries = await Promise.all([
    addEntry({
      event: lowerFeeLaterCode,
      participant: entrantA,
      submittedAt: new Date("2027-06-01T09:01:00.000Z"),
    }),
    addEntry({
      event: lowerFeeEarlierCode,
      participant: entrantB,
      submittedAt: new Date("2027-06-01T09:02:00.000Z"),
    }),
    addEntry({
      event: higherFee,
      participant: entrantC,
      submittedAt: new Date("2027-06-01T09:03:00.000Z"),
    }),
  ]);
  const originalQueueDetails = queueEntries.map((entry) => ({
    id: String(entry._id),
    submittedAt: entry.submittedAt.getTime(),
  }));

  assert.equal(
    (await EventEntry.find({ event: higherFee._id, status: "waitlisted" })).length,
    1,
  );
  assert.equal(
    (
      await Event.find({
        status: "published",
        startsAt: { $lte: settings.festivalClock },
        endsAt: { $gt: settings.festivalClock },
      })
    ).length,
    3,
  );
  const result = await waitlistService.settleWaitlists();
  assert.deepEqual(result.promotedEntryIds, [
    String(queueEntries[2]._id),
    String(queueEntries[1]._id),
    String(queueEntries[0]._id),
  ]);
  assert.equal(result.promoted, 3);
  for (const [index, entry] of queueEntries.entries()) {
    assert.equal(entry.status, "confirmed");
    assert.ok(entry.confirmedAt instanceof Date);
    assert.equal(entry.confirmedAt.getTime(), settings.festivalClock.getTime());
    assert.equal(String(entry._id), originalQueueDetails[index].id);
    assert.equal(
      entry.submittedAt.getTime(),
      originalQueueDetails[index].submittedAt,
    );
    const invoice = [...invoices.values()].find(
      (record) => String(record.entry) === String(entry._id),
    );
    assert.ok(invoice);
    assert.equal(invoice.confirmedAt.getTime(), entry.confirmedAt.getTime());
    assert.equal(invoice.discountPercent, 0);
  }
  assert.equal(invoices.size, 3);
  for (const entry of existingEntries) {
    assert.equal(entry.status, "confirmed");
  }
  assert.equal(
    [...notifications.values()].filter((notice) => notice.action === "entry_promoted").length,
    3,
  );
  const systemPromotions = [...auditRecords.values()].filter(
    (audit) => audit.action === "waitlist_promoted",
  );
  assert.equal(systemPromotions.length, 3);
  assert.ok(systemPromotions.every((audit) => audit.actorType === "system"));
  assert.ok(systemPromotions.every((audit) => audit.actor == null));
});

test("within an event, division outranks submission time and time orders entries within a division", async () => {
  const aLater = createParticipant("A Later", "A");
  const aEarlier = createParticipant("A Earlier", "A");
  const bEarlier = createParticipant("B Earlier", "B");
  const cEarlier = createParticipant("C Earlier", "C");
  const existing = createParticipant("Event Occupant");
  const event = createEvent({ eventCode: "DIVISION1", capacity: 4 });
  await addEntry({ event, participant: existing, status: "confirmed" });

  const queue = await Promise.all([
    addEntry({
      event,
      participant: aLater,
      priorityDivision: "A",
      submittedAt: new Date("2027-06-01T09:04:00.000Z"),
    }),
    addEntry({
      event,
      participant: aEarlier,
      priorityDivision: "A",
      submittedAt: new Date("2027-06-01T09:01:00.000Z"),
    }),
    addEntry({
      event,
      participant: bEarlier,
      priorityDivision: "B",
      submittedAt: new Date("2027-06-01T09:00:00.000Z"),
    }),
    addEntry({
      event,
      participant: cEarlier,
      priorityDivision: "C",
      submittedAt: new Date("2027-06-01T09:00:00.000Z"),
    }),
  ]);

  const result = await waitlistService.settleWaitlists();
  assert.deepEqual(result.promotedEntryIds, [
    String(queue[1]._id),
    String(queue[0]._id),
    String(queue[2]._id),
  ]);
  assert.equal(queue[3].status, "waitlisted");
});

test("blocked high-priority entries retain their queue position while eligible entries promote", async () => {
  const blocked = createParticipant("Blocked A", "A");
  const eligible = createParticipant("Eligible B", "B");
  const existing = createParticipant("Current Confirmation");
  const event = createEvent({ eventCode: "BLOCKED1", capacity: 2 });
  await addEntry({ event, participant: existing, status: "confirmed" });
  for (let index = 0; index < 3; index += 1) {
    await addEntry({
      event: createEvent({
        eventCode: `OLD${index}`,
        startsAt: new Date("2026-01-01T09:00:00.000Z"),
        endsAt: new Date("2026-01-01T11:00:00.000Z"),
      }),
      participant: blocked,
      status: "confirmed",
      confirmedAt: new Date("2026-01-01T09:30:00.000Z"),
    });
  }
  const blockedAt = new Date("2027-06-01T09:00:00.000Z");
  const blockedEntry = await addEntry({
    event,
    participant: blocked,
    priorityDivision: "A",
    submittedAt: blockedAt,
  });
  const eligibleEntry = await addEntry({
    event,
    participant: eligible,
    priorityDivision: "B",
    submittedAt: new Date("2027-06-01T09:01:00.000Z"),
  });

  const result = await waitlistService.settleWaitlists();
  assert.deepEqual(result.promotedEntryIds, [String(eligibleEntry._id)]);
  assert.equal(blockedEntry.status, "waitlisted");
  assert.equal(blockedEntry.submittedAt.getTime(), blockedAt.getTime());
  assert.equal(blockedEntry.priorityDivision, "A");
  assert.equal(eligibleEntry.status, "confirmed");
});

test("waitlist promotion skips entrants with another overlapping confirmed session", async () => {
  const queued = createParticipant("Schedule Blocked Entrant");
  const event = createEvent({ eventCode: "SCHEDULE1", capacity: 2 });
  const competingEvent = createEvent({ eventCode: "SCHEDULE2", capacity: 2 });
  for (const scheduledEvent of [event, competingEvent]) {
    scheduledEvent.programState = "scheduled";
    scheduledEvent.programDay = "2027-06-01";
    scheduledEvent.sessionStartsAt = new Date("2027-06-01T04:00:00.000Z");
    scheduledEvent.sessionEndsAt = new Date("2027-06-01T05:00:00.000Z");
    scheduledEvent.scheduleVersion = 1;
  }
  await addEntry({
    event: competingEvent,
    participant: queued,
    status: "confirmed",
  });
  const waitingEntry = await addEntry({
    event,
    participant: queued,
    submittedAt: new Date("2027-06-01T09:00:00.000Z"),
  });

  const result = await waitlistService.settleWaitlists();
  assert.equal(result.promoted, 0);
  assert.equal(waitingEntry.status, "waitlisted");
  assert.equal(waitingEntry.submittedAt.toISOString(), "2027-06-01T09:00:00.000Z");
  assert.equal(notifications.size, 0);
});

test("a blocked team claim checks every member and does not prevent other eligible promotions", async () => {
  const captain = createParticipant("Team Captain", "A");
  const blockedMember = createParticipant("Limited Member", "C");
  const eligibleCaptain = createParticipant("Eligible Captain", "B");
  const eligibleMember = createParticipant("Eligible Member", "C");
  const event = createEvent({
    eventCode: "TEAMQUEUE",
    capacity: 1,
    format: "Competition",
  });
  for (let index = 0; index < 3; index += 1) {
    await addEntry({
      event: createEvent({
        eventCode: `HIST${index}`,
        startsAt: new Date("2026-01-01T09:00:00.000Z"),
        endsAt: new Date("2026-01-01T11:00:00.000Z"),
      }),
      participant: blockedMember,
      status: "confirmed",
      confirmedAt: new Date("2026-01-01T09:30:00.000Z"),
    });
  }

  const team = new Team({
    event: event._id,
    eventCode: event.eventCode,
    name: "Blocked Team",
    captain: captain._id,
    members: [captain, blockedMember].map((member) => ({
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
    event,
    participant: captain,
    priorityDivision: "A",
    submittedAt: new Date("2027-06-01T09:00:00.000Z"),
    team,
    captain,
    roster: team.members.map((member) => ({
      participant: member.participant,
      name: member.name,
      email: member.email,
      academicDivision: member.academicDivision,
    })),
  });
  team.lockedByEntry = teamEntry._id;
  const pendingNotificationCount = notifications.size;
  const eligibleTeam = new Team({
    event: event._id,
    eventCode: event.eventCode,
    name: "Eligible Team",
    captain: eligibleCaptain._id,
    members: [eligibleCaptain, eligibleMember].map((member) => ({
      participant: member._id,
      name: member.name,
      email: member.email,
      academicDivision: member.academicDivision,
    })),
    rosterLocked: true,
    lockedByEntry: new mongoose.Types.ObjectId(),
  });
  await eligibleTeam.validate();
  eligibleTeam.isNew = false;
  eligibleTeam.$__reset();
  teams.set(eligibleTeam.id, eligibleTeam);
  const eligibleEntry = await addEntry({
    event,
    participant: eligibleCaptain,
    priorityDivision: "B",
    submittedAt: new Date("2027-06-01T09:01:00.000Z"),
    team: eligibleTeam,
    captain: eligibleCaptain,
    roster: eligibleTeam.members.map((member) => ({
      participant: member.participant,
      name: member.name,
      email: member.email,
      academicDivision: member.academicDivision,
    })),
  });
  eligibleTeam.lockedByEntry = eligibleEntry._id;

  const result = await waitlistService.settleWaitlists();
  assert.deepEqual(result.promotedEntryIds, [String(eligibleEntry._id)]);
  assert.equal(teamEntry.status, "waitlisted");
  assert.equal(teamEntry.submittedAt.toISOString(), "2027-06-01T09:00:00.000Z");
  assert.equal(eligibleEntry.status, "confirmed");
  assert.equal(notifications.size - pendingNotificationCount, 2);
});

test("full or closed events are not promoted, and no existing confirmation is displaced", async () => {
  const queued = createParticipant("Queued Participant");
  const current = createParticipant("Confirmed Participant");
  const full = createEvent({ eventCode: "FULL1", capacity: 1 });
  const closed = createEvent({
    eventCode: "CLOSED1",
    capacity: 2,
    endsAt: new Date("2027-06-01T10:00:00.000Z"),
  });
  const cancelled = createEvent({ eventCode: "CANCELLED1", capacity: 2 });
  cancelled.status = "cancelled";
  const originalConfirmedAt = new Date("2027-06-01T09:10:00.000Z");
  const confirmed = await addEntry({
    event: full,
    participant: current,
    status: "confirmed",
    confirmedAt: originalConfirmedAt,
  });
  const fullWaitlist = await addEntry({
    event: full,
    participant: queued,
    submittedAt: new Date("2027-06-01T09:20:00.000Z"),
  });
  const closedWaitlist = await addEntry({
    event: closed,
    participant: queued,
    submittedAt: new Date("2027-06-01T09:30:00.000Z"),
  });
  const cancelledWaitlist = await addEntry({
    event: cancelled,
    participant: queued,
    submittedAt: new Date("2027-06-01T09:40:00.000Z"),
  });

  const result = await waitlistService.settleWaitlists();
  assert.equal(result.promoted, 0);
  assert.equal(fullWaitlist.status, "waitlisted");
  assert.equal(closedWaitlist.status, "waitlisted");
  assert.equal(cancelledWaitlist.status, "waitlisted");
  assert.equal(confirmed.status, "confirmed");
  assert.equal(confirmed.confirmedAt.getTime(), originalConfirmedAt.getTime());
  assert.equal(notifications.size, 0);
});

test("settlement is idempotent under concurrent calls", async () => {
  const queued = createParticipant("Concurrent Claim");
  const event = createEvent({ eventCode: "CONCURRENT", capacity: 1 });
  const entry = await addEntry({
    event,
    participant: queued,
    submittedAt: new Date("2027-06-01T09:00:00.000Z"),
  });

  const results = await Promise.all([
    waitlistService.settleWaitlists(),
    waitlistService.settleWaitlists(),
  ]);
  assert.deepEqual(results.map((result) => result.promoted).sort(), [0, 1]);
  assert.equal(entry.status, "confirmed");
  assert.equal(notifications.size, 1);
  assert.equal(invoices.size, 1);
  const invoice = [...invoices.values()][0];
  assert.equal(String(invoice.entry), String(entry._id));
  assert.equal(invoice.confirmedAt.getTime(), entry.confirmedAt.getTime());
  assert.equal(invoice.amountDuePkr, 0);
  assert.equal(invoice.balancePkr, 0);
  assert.equal(invoice.status, "settled");
});
