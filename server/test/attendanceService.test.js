const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const AttendanceRecord = require("../src/models/AttendanceRecord");
const AuditRecord = require("../src/models/AuditRecord");
const Event = require("../src/models/Event");
const EventEntry = require("../src/models/EventEntry");
const EventSessionAllocation = require("../src/models/EventSessionAllocation");
const FestivalSettings = require("../src/models/FestivalSettings");
const Invoice = require("../src/models/Invoice");
const Notification = require("../src/models/Notification");
const Venue = require("../src/models/Venue");
const attendanceService = require("../src/services/attendanceService");

const originals = {
  transaction: mongoose.connection.transaction,
  eventFindById: Event.findById,
  eventUpdateOne: Event.updateOne,
  eventSave: Event.prototype.save,
  entryFind: EventEntry.find,
  allocationFindOne: EventSessionAllocation.findOne,
  settingsFindOne: FestivalSettings.findOne,
  settingsFindOneAndUpdate: FestivalSettings.findOneAndUpdate,
  invoiceFind: Invoice.find,
  invoiceFindOne: Invoice.findOne,
  venueFindById: Venue.findById,
  attendanceCreate: AttendanceRecord.create,
  attendanceFind: AttendanceRecord.find,
  attendanceFindOne: AttendanceRecord.findOne,
  attendanceSave: AttendanceRecord.prototype.save,
  notificationCreate: Notification.create,
  auditCreate: AuditRecord.create,
};

function valueFor(document, field) {
  return field.split(".").reduce((value, part) => value?.[part], document);
}

function idEquals(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function matches(document, filter = {}) {
  return Object.entries(filter).every(([field, expected]) => {
    const actual = valueFor(document, field);
    if (expected && typeof expected === "object" && !(expected instanceof Date)) {
      if ("$in" in expected) {
        return expected.$in.some((value) => idEquals(actual, value));
      }
    }
    return idEquals(actual, expected);
  });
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
              const a = valueFor(left, field);
              const b = valueFor(right, field);
              if (idEquals(a, b)) continue;
              if (a == null) return -1 * direction;
              if (b == null) return direction;
              return (a < b ? -1 : 1) * direction;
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

let organizer;
let otherOrganizer;
let admin;
let event;
let festival;
let allocation;
let allocations;
let venue;
let settings;
let entries;
let invoices;
let attendanceRecords;
let notifications;
let audits;
let transactionTail;

function makeEntry({ eventId, participant, name, entryStatus = "confirmed" }) {
  return {
    _id: new mongoose.Types.ObjectId(),
    event: eventId,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    entrantType: "individual",
    captain: null,
    team: null,
    teamName: undefined,
    status: entryStatus,
    roster: [{ participant, name, academicDivision: "A" }],
  };
}

function makeInvoice(entry, settled) {
  return {
    _id: new mongoose.Types.ObjectId(),
    entry: entry._id,
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    amountDuePkr: 1000,
    verifiedAmountPkr: settled ? 1000 : 0,
    balancePkr: settled ? 0 : 1000,
    status: settled ? "settled" : "unpaid",
  };
}

test.before(() => {
  mongoose.connection.transaction = (work) => {
    const result = transactionTail.then(() =>
      work({ inTransaction: () => true }),
    );
    transactionTail = result.catch(() => {});
    return result;
  };
  Event.findById = (id) =>
    query(() => (idEquals(event._id, id) ? event : null));
  Event.updateOne = async (filter, update) => {
    if (!matches(event, filter)) return { matchedCount: 0 };
    event.registrationLockVersion =
      (event.registrationLockVersion || 0) +
      update.$inc.registrationLockVersion;
    return { matchedCount: 1 };
  };
  Event.prototype.save = async function saveEvent() {
    await this.validate();
    event = this;
    this.isNew = false;
    return this;
  };
  EventEntry.find = (filter) =>
    query(() => entries.filter((entry) => matches(entry, filter)));
  EventSessionAllocation.findOne = (filter) =>
    query(() => allocations.find((item) => matches(item, filter)) || null);
  FestivalSettings.findOne = () => query(() => settings);
  FestivalSettings.findOneAndUpdate = async (filter, update) => {
    if (!matches(settings, filter)) return null;
    settings.registrationLockVersion =
      (settings.registrationLockVersion || 0) +
      update.$inc.registrationLockVersion;
    return settings;
  };
  Invoice.find = (filter) =>
    query(() => invoices.filter((invoice) => matches(invoice, filter)));
  Invoice.findOne = (filter) =>
    query(() => invoices.find((invoice) => matches(invoice, filter)) || null);
  Venue.findById = (id) =>
    query(() => (idEquals(venue._id, id) ? venue : null));
  AttendanceRecord.create = async (documents) => {
    const created = [];
    for (const document of documents) {
      const record = new AttendanceRecord(document);
      await record.validate();
      record.isNew = false;
      attendanceRecords.push(record);
      created.push(record);
    }
    return created;
  };
  AttendanceRecord.find = (filter) =>
    query(() =>
      attendanceRecords.filter((record) => matches(record, filter)),
    );
  AttendanceRecord.findOne = (filter) =>
    query(() =>
      attendanceRecords.find((record) => matches(record, filter)) || null,
    );
  AttendanceRecord.prototype.save = async function saveAttendanceRecord() {
    await this.validate();
    attendanceRecords = attendanceRecords.map((record) =>
      idEquals(record._id, this._id) ? this : record,
    );
    this.isNew = false;
    return this;
  };
  Notification.create = async (documents) => {
    const created = [];
    for (const document of documents) {
      const notification = new Notification(document);
      await notification.validate();
      notifications.push(notification);
      created.push(notification);
    }
    return created;
  };
  AuditRecord.create = async (documents) => {
    const created = [];
    for (const document of documents) {
      const audit = new AuditRecord(document);
      await audit.validate();
      audits.push(audit);
      created.push(audit);
    }
    return created;
  };
});

test.after(() => {
  mongoose.connection.transaction = originals.transaction;
  Event.findById = originals.eventFindById;
  Event.updateOne = originals.eventUpdateOne;
  Event.prototype.save = originals.eventSave;
  EventEntry.find = originals.entryFind;
  EventSessionAllocation.findOne = originals.allocationFindOne;
  FestivalSettings.findOne = originals.settingsFindOne;
  FestivalSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
  Invoice.find = originals.invoiceFind;
  Invoice.findOne = originals.invoiceFindOne;
  Venue.findById = originals.venueFindById;
  AttendanceRecord.create = originals.attendanceCreate;
  AttendanceRecord.find = originals.attendanceFind;
  AttendanceRecord.findOne = originals.attendanceFindOne;
  AttendanceRecord.prototype.save = originals.attendanceSave;
  Notification.create = originals.notificationCreate;
  AuditRecord.create = originals.auditCreate;
});

test.beforeEach(() => {
  organizer = { _id: new mongoose.Types.ObjectId(), role: "organizer" };
  otherOrganizer = { _id: new mongoose.Types.ObjectId(), role: "organizer" };
  admin = { _id: new mongoose.Types.ObjectId(), role: "admin" };
  const venueId = new mongoose.Types.ObjectId();
  const allocationId = new mongoose.Types.ObjectId();
  festival = { _id: new mongoose.Types.ObjectId() };
  settings = {
    _id: festival._id,
    festivalClock: new Date("2027-01-15T08:30:00.000Z"),
    festivalStartDate: "2027-01-15",
    festivalEndDate: "2027-01-17",
    registrationLockVersion: 0,
  };
  venue = {
    _id: venueId,
    code: "HALL-A",
    name: "Main Hall",
    seatCount: 100,
    status: "active",
  };
  allocation = {
    _id: allocationId,
    event: new mongoose.Types.ObjectId(),
    eventCode: "ATTEND2027",
    version: 1,
    venue: venueId,
    venueCode: venue.code,
    venueName: venue.name,
    venueSeatCountSnapshot: 100,
    eventFormat: "Workshop",
    eventCapacitySnapshot: 10,
    programDay: "2027-01-15",
    sessionStartsAt: new Date("2027-01-15T04:00:00.000Z"),
    sessionEndsAt: new Date("2027-01-15T05:00:00.000Z"),
  };
  event = new Event({
    _id: allocation.event,
    eventCode: allocation.eventCode,
    title: "Attendance Workshop",
    description: "Test workshop",
    format: "Workshop",
    startsAt: new Date("2026-12-01T10:00:00.000Z"),
    endsAt: new Date("2026-12-02T10:00:00.000Z"),
    venue: venue.name,
    capacity: 10,
    feePkr: 1000,
    programState: "scheduled",
    venueRef: venueId,
    programDay: allocation.programDay,
    sessionStartsAt: allocation.sessionStartsAt,
    sessionEndsAt: allocation.sessionEndsAt,
    scheduleVersion: allocation.version,
    attendanceState: "not_open",
    createdBy: organizer._id,
    festival: festival._id,
    status: "published",
  });
  allocation.event = event._id;
  allocations = [allocation];
  const firstEntry = makeEntry({
    eventId: event._id,
    participant: new mongoose.Types.ObjectId(),
    name: "Unpaid Participant",
  });
  const secondEntry = makeEntry({
    eventId: event._id,
    participant: new mongoose.Types.ObjectId(),
    name: "Paid Participant",
  });
  entries = [firstEntry, secondEntry];
  invoices = [makeInvoice(firstEntry, false), makeInvoice(secondEntry, true)];
  attendanceRecords = [];
  notifications = [];
  audits = [];
  transactionTail = Promise.resolve();
});

test("attendance opens only after registration closes and snapshots the current session and confirmed roster", async () => {
  settings.festivalClock = new Date(event.endsAt.getTime() - 60_000);
  await assert.rejects(
    attendanceService.openAttendance(String(event._id), organizer),
    /after registration closes/,
  );
  assert.equal(attendanceRecords.length, 0);

  settings.festivalClock = new Date("2027-01-15T08:30:00.000Z");
  const result = await attendanceService.openAttendance(
    String(event._id),
    organizer,
  );

  assert.equal(event.attendanceState, "open");
  assert.equal(event.attendanceOpenedAt.getTime(), settings.festivalClock.getTime());
  assert.equal(result.records.length, 2);
  assert.equal(result.records[0].venueCode, "HALL-A");
  assert.equal(result.records[0].allocationVersion, 1);
  assert.equal(result.records[0].rosterSnapshot.length, 1);
  assert.equal(result.records[0].decisions[0].status, "pending");
  assert.equal(audits[0].action, "attendance_opened");
  assert.equal(notifications.length, 2);
});

test("the owning organizer receives schedule, invoice eligibility, and attendance progress", async () => {
  const beforeOpen = await attendanceService.getAttendance(
    String(event._id),
    organizer,
  );
  assert.equal(beforeOpen.canOpen, true);
  assert.equal(beforeOpen.summary.confirmedEntryCount, 2);
  assert.equal(beforeOpen.summary.confirmedMemberCount, 2);

  await attendanceService.openAttendance(String(event._id), organizer);
  const opened = await attendanceService.getAttendance(
    String(event._id),
    organizer,
  );

  assert.equal(opened.canFinalize, false);
  assert.equal(opened.summary.pendingMemberCount, 2);
  assert.equal(opened.allocation.venueCode, "HALL-A");
  assert.equal(
    opened.records.some(({ invoice }) => invoice?.fullySettled),
    true,
  );
});

test("only settled entries can be marked present; absent remains valid for unpaid entries", async () => {
  await attendanceService.openAttendance(String(event._id), organizer);
  const unpaidRecord = attendanceRecords.find((record) =>
    idEquals(record.entry, entries[0]._id),
  );
  const settledRecord = attendanceRecords.find((record) =>
    idEquals(record.entry, entries[1]._id),
  );
  const unpaidMember = unpaidRecord.rosterSnapshot[0].participant;
  const settledMember = settledRecord.rosterSnapshot[0].participant;

  await assert.rejects(
    attendanceService.updateAttendanceDecision(
      String(event._id),
      String(unpaidRecord.entry),
      { participantId: String(unpaidMember), status: "present" },
      organizer,
    ),
    /fully settled entries/,
  );
  await attendanceService.updateAttendanceDecision(
    String(event._id),
    String(unpaidRecord.entry),
    { participantId: String(unpaidMember), status: "absent" },
    organizer,
  );
  await attendanceService.updateAttendanceDecision(
    String(event._id),
    String(settledRecord.entry),
    { participantId: String(settledMember), status: "present" },
    organizer,
  );

  assert.equal(unpaidRecord.decisions[0].status, "absent");
  assert.equal(settledRecord.decisions[0].status, "present");
  assert.equal(
    unpaidRecord.decisions[0].decidedAt.getTime(),
    settings.festivalClock.getTime(),
  );
});

test("attendance cannot finalize until every confirmed member has a decision", async () => {
  await attendanceService.openAttendance(String(event._id), organizer);
  await assert.rejects(
    attendanceService.finalizeAttendance(String(event._id), organizer),
    /every confirmed member/,
  );

  for (const record of attendanceRecords) {
    await attendanceService.updateAttendanceDecision(
      String(event._id),
      String(record.entry),
      {
        participantId: String(record.rosterSnapshot[0].participant),
        status: "absent",
      },
      organizer,
    );
  }
  const result = await attendanceService.finalizeAttendance(
    String(event._id),
    organizer,
  );

  assert.equal(event.attendanceState, "final");
  assert.equal(result.records.length, 2);
  assert.ok(result.records.every((record) => record.state === "final"));
  assert.ok(result.records.every((record) => record.finalizedBy.equals(organizer._id)));
  assert.ok(result.records.every((record) => record.finalizedAt.getTime() === settings.festivalClock.getTime()));
  assert.equal(audits.at(-1).action, "attendance_finalized");
  assert.equal(notifications.filter(({ action }) => action === "attendance_finalized").length, 2);

  await assert.rejects(
    attendanceService.updateAttendanceDecision(
      String(event._id),
      String(result.records[0].entry),
      {
        participantId: String(result.records[0].rosterSnapshot[0].participant),
        status: "present",
      },
      organizer,
    ),
    /not open for updates/,
  );
  await assert.rejects(
    attendanceService.finalizeAttendance(String(event._id), organizer),
    /Only open attendance/,
  );
});

test("only the owning organizer may access attendance and an admin cannot open it", async () => {
  await assert.rejects(
    attendanceService.getAttendance(String(event._id), otherOrganizer),
    { statusCode: 404 },
  );
  await assert.rejects(
    attendanceService.openAttendance(String(event._id), admin),
    { statusCode: 403 },
  );
  await assert.rejects(
    attendanceService.finalizeAttendance(String(event._id), otherOrganizer),
    { statusCode: 404 },
  );
});

test("attendance requires a published event and a valid current allocation", async () => {
  event.programState = "unscheduled";
  event.venueRef = null;
  event.programDay = null;
  event.sessionStartsAt = null;
  event.sessionEndsAt = null;
  event.scheduleVersion = 0;
  await assert.rejects(
    attendanceService.openAttendance(String(event._id), organizer),
    /Schedule the event/,
  );
});
