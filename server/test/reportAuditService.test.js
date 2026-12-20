const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const AuditRecord = require("../src/models/AuditRecord");
const Event = require("../src/models/Event");
const EventEntry = require("../src/models/EventEntry");
const EventSessionAllocation = require("../src/models/EventSessionAllocation");
const Invoice = require("../src/models/Invoice");
const PaymentSubmission = require("../src/models/PaymentSubmission");
const PaymentVerification = require("../src/models/PaymentVerification");
const RefundEntitlement = require("../src/models/RefundEntitlement");
const RefundInstallment = require("../src/models/RefundInstallment");
const User = require("../src/models/User");
const adminReportService = require("../src/services/adminReportService");
const auditService = require("../src/services/auditService");
const refundService = require("../src/services/refundService");

const originals = {
  transaction: mongoose.connection.transaction,
  eventFind: Event.find,
  eventFindById: Event.findById,
  entryFind: EventEntry.find,
  entryFindById: EventEntry.findById,
  invoiceFind: Invoice.find,
  invoiceFindOne: Invoice.findOne,
  submissionFind: PaymentSubmission.find,
  submissionFindOne: PaymentSubmission.findOne,
  verificationFind: PaymentVerification.find,
  entitlementFind: RefundEntitlement.find,
  installmentFind: RefundInstallment.find,
  userFind: User.find,
  auditFind: AuditRecord.find,
  auditCountDocuments: AuditRecord.countDocuments,
  auditCreate: AuditRecord.create,
  auditExists: AuditRecord.exists,
  allocationFind: EventSessionAllocation.find,
  refundHistory: refundService.getEntryRefundHistory,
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
    this.skipValue = 0;
    this.limitValue = Infinity;
  }

  select() {
    return this;
  }

  session() {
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

  lean() {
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
        return Array.isArray(result)
          ? result.slice(this.skipValue, this.skipValue + this.limitValue)
          : result;
      })
      .then(onFulfilled, onRejected);
  }
}

function query(resolve) {
  return new MemoryQuery(resolve);
}

let admin;
let organizer;
let events;
let entries;
let invoices;
let submissions;
let decisions;
let entitlements;
let installments;
let users;
let auditRecords;
let allocations;
let entry;
let event;

test.before(() => {
  mongoose.connection.transaction = (work) =>
    work({ inTransaction: () => true });
  Event.find = (filter) => query(() => events.filter((item) => matches(item, filter)));
  Event.findById = (id) => query(() => events.find((item) => idEquals(item, id)) || null);
  EventEntry.find = (filter) => query(() => entries.filter((item) => matches(item, filter)));
  EventEntry.findById = (id) => query(() => entries.find((item) => idEquals(item, id)) || null);
  Invoice.find = (filter) => query(() => invoices.filter((item) => matches(item, filter)));
  Invoice.findOne = (filter) => query(() => invoices.find((item) => matches(item, filter)) || null);
  PaymentSubmission.find = (filter) =>
    query(() => submissions.filter((item) => matches(item, filter)));
  PaymentSubmission.findOne = (filter) =>
    query(() => submissions.find((item) => matches(item, filter)) || null);
  PaymentVerification.find = (filter) =>
    query(() => decisions.filter((item) => matches(item, filter)));
  RefundEntitlement.find = (filter) =>
    query(() => entitlements.filter((item) => matches(item, filter)));
  RefundInstallment.find = (filter) =>
    query(() => installments.filter((item) => matches(item, filter)));
  User.find = (filter) => query(() => users.filter((item) => matches(item, filter)));
  AuditRecord.find = (filter) =>
    query(() => auditRecords.filter((item) => matches(item, filter)));
  AuditRecord.countDocuments = (filter) =>
    query(() => auditRecords.filter((item) => matches(item, filter)).length);
  AuditRecord.create = async (documents) => {
    const created = (Array.isArray(documents) ? documents : [documents]).map((document) => ({
      _id: new mongoose.Types.ObjectId(),
      ...document,
    }));
    auditRecords.push(...created);
    return Array.isArray(documents) ? created : created[0];
  };
  AuditRecord.exists = (filter) =>
    query(() => auditRecords.some((item) => matches(item, filter)) || null);
  EventSessionAllocation.find = (filter) =>
    query(() => allocations.filter((item) => matches(item, filter)));
  refundService.getEntryRefundHistory = async () => ({
    entitlements: [],
    installments: [],
    totalEntitlementPkr: 0,
    refundedPkr: 0,
    remainingPkr: 0,
    currentEntitlementPkr: 0,
  });
});

test.after(() => {
  mongoose.connection.transaction = originals.transaction;
  Event.find = originals.eventFind;
  Event.findById = originals.eventFindById;
  EventEntry.find = originals.entryFind;
  EventEntry.findById = originals.entryFindById;
  Invoice.find = originals.invoiceFind;
  Invoice.findOne = originals.invoiceFindOne;
  PaymentSubmission.find = originals.submissionFind;
  PaymentSubmission.findOne = originals.submissionFindOne;
  PaymentVerification.find = originals.verificationFind;
  RefundEntitlement.find = originals.entitlementFind;
  RefundInstallment.find = originals.installmentFind;
  User.find = originals.userFind;
  AuditRecord.find = originals.auditFind;
  AuditRecord.countDocuments = originals.auditCountDocuments;
  AuditRecord.create = originals.auditCreate;
  AuditRecord.exists = originals.auditExists;
  EventSessionAllocation.find = originals.allocationFind;
  refundService.getEntryRefundHistory = originals.refundHistory;
});

test.beforeEach(() => {
  admin = { _id: new mongoose.Types.ObjectId(), role: "admin" };
  organizer = { _id: new mongoose.Types.ObjectId(), role: "organizer" };
  const secondOrganizer = new mongoose.Types.ObjectId();
  const firstEventId = new mongoose.Types.ObjectId();
  const secondEventId = new mongoose.Types.ObjectId();
  event = {
    _id: firstEventId,
    eventCode: "ART-01",
    title: "Art Workshop",
    createdBy: organizer._id,
  };
  events = [
    event,
    {
      _id: secondEventId,
      eventCode: "SCI-02",
      title: "Science Workshop",
      createdBy: secondOrganizer,
    },
  ];
  entry = {
    _id: new mongoose.Types.ObjectId(),
    event: firstEventId,
    eventCode: event.eventCode,
    status: "confirmed",
    teamName: null,
    roster: [{ participant: new mongoose.Types.ObjectId(), name: "Entrant", academicDivision: "Open" }],
  };
  entries = [
    entry,
    { _id: new mongoose.Types.ObjectId(), event: firstEventId, status: "waitlisted" },
    { _id: new mongoose.Types.ObjectId(), event: firstEventId, status: "withdrawn" },
    { _id: new mongoose.Types.ObjectId(), event: firstEventId, status: "expired" },
    { _id: new mongoose.Types.ObjectId(), event: secondEventId, status: "confirmed" },
  ];
  invoices = [
    { _id: new mongoose.Types.ObjectId(), event: firstEventId, entry: entry._id, verifiedAmountPkr: 100 },
    { _id: new mongoose.Types.ObjectId(), event: firstEventId, entry: new mongoose.Types.ObjectId(), verifiedAmountPkr: 50 },
    { _id: new mongoose.Types.ObjectId(), event: secondEventId, entry: new mongoose.Types.ObjectId(), verifiedAmountPkr: 20 },
  ];
  submissions = [];
  decisions = [
    { event: firstEventId, decision: "verified", amountPkr: 100 },
    { event: firstEventId, decision: "verified", amountPkr: 50 },
    { event: secondEventId, decision: "verified", amountPkr: 20 },
  ];
  entitlements = [
    { event: firstEventId, entry: entry._id, state: "current", entitlementPkr: 120 },
    { event: secondEventId, entry: new mongoose.Types.ObjectId(), state: "current", entitlementPkr: 10 },
  ];
  installments = [
    { event: firstEventId, entry: entry._id, amountPkr: 30 },
    { event: secondEventId, entry: entitlements[1].entry, amountPkr: 5 },
  ];
  users = [];
  auditRecords = [];
  allocations = [];
});

test("admin financial report jointly filters organizer and event and calculates ledger totals", async () => {
  const report = await adminReportService.getFinancialReport(
    { organizerId: String(organizer._id), eventId: String(event._id) },
    admin,
  );

  assert.equal(report.reports.length, 1);
  assert.deepEqual(report.reports[0].entryCounts, {
    confirmed: 1,
    waitlisted: 1,
    withdrawn: 1,
    expired: 1,
  });
  assert.equal(report.reports[0].verifiedReceiptsPkr, 150);
  assert.equal(report.reports[0].refundsPaidPkr, 30);
  assert.equal(report.reports[0].refundsOutstandingPkr, 90);
  assert.equal(report.totals.netCashRetainedPkr, 120);

  const mismatch = await adminReportService.getFinancialReport(
    { organizerId: String(organizer._id), eventId: String(events[1]._id) },
    admin,
  );
  assert.deepEqual(mismatch.reports, []);
});

test("financial report retains the signed net-cash calculation", async () => {
  decisions[0].amountPkr = 10;
  decisions[1].amountPkr = 0;
  installments[0].amountPkr = 25;

  const report = await adminReportService.getFinancialReport(
    { eventId: String(event._id) },
    admin,
  );

  assert.equal(report.reports[0].netCashRetainedPkr, -15);
});

test("financial history resolves trimmed case-insensitive payment references", async () => {
  const submission = {
    _id: new mongoose.Types.ObjectId(),
    entry: entry._id,
    normalizedReference: "PAY-123",
    reference: "PAY-123",
    amountPkr: 100,
    status: "verified",
    submittedAt: new Date("2028-01-02T03:04:00Z"),
  };
  submissions = [submission];
  invoices[0] = {
    ...invoices[0],
    entry: entry._id,
    baseFeePkr: 100,
    discountPercent: 0,
    discountPkr: 0,
    amountDuePkr: 100,
    verifiedAmountPkr: 100,
    balancePkr: 0,
    voidedBalancePkr: 0,
    status: "settled",
  };
  const paymentDecision = {
    _id: new mongoose.Types.ObjectId(),
    entry: entry._id,
    paymentSubmission: submission._id,
    decision: "verified",
    reason: "",
    decidedBy: admin._id,
    actorType: "user",
    festivalAt: new Date("2028-01-02T04:00:00Z"),
  };
  decisions = [paymentDecision];
  users = [{ _id: admin._id, name: "Festival Admin", email: "admin@example.test" }];

  const history = await adminReportService.getFinancialHistory(
    { reference: "  pay-123 " },
    admin,
  );

  assert.equal(history.entry.id, String(entry._id));
  assert.equal(history.invoice.verifiedAmountPkr, 100);
  assert.equal(history.payments[0].decision.actor.name, "Festival Admin");
  assert.equal(history.payments[0].decision.outcome, "verified");
});

test("financial endpoints reject non-admins and ambiguous lookup filters", async () => {
  await assert.rejects(
    adminReportService.getFinancialReport({}, organizer),
    { statusCode: 403 },
  );
  await assert.rejects(
    adminReportService.getFinancialHistory({}, admin),
    { statusCode: 400 },
  );
  await assert.rejects(
    adminReportService.getFinancialHistory(
      { entryId: String(entry._id), reference: "PAY-123" },
      admin,
    ),
    { statusCode: 400 },
  );
});

test("audit query filters event and action, reports system actors, and paginates", async () => {
  const systemRecord = {
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    eventCode: event.eventCode,
    action: "event_cancelled",
    actorType: "system",
    actor: null,
    festivalAt: new Date("2028-01-02T04:00:00Z"),
    relatedModel: "Event",
    relatedRecord: event._id,
    before: { status: "published" },
    after: { status: "cancelled" },
  };
  const userRecord = {
    ...systemRecord,
    _id: new mongoose.Types.ObjectId(),
    action: "allocation_moved",
    actorType: "user",
    actor: admin._id,
  };
  auditRecords = [systemRecord, userRecord];
  users = [{ _id: admin._id, name: "Festival Admin", email: "admin@example.test" }];

  const result = await auditService.listAuditRecords(
    { eventId: String(event._id), action: "event_cancelled", page: "1", limit: "1" },
    admin,
  );

  assert.equal(result.records.length, 1);
  assert.deepEqual(result.records[0].actor, { type: "system", name: "System" });
  assert.equal(result.pagination.total, 1);
  assert.equal(result.records[0].before.status, "published");

  const userActorResult = await auditService.listAuditRecords(
    { eventId: String(event._id), action: "allocation_moved" },
    admin,
  );
  assert.deepEqual(userActorResult.records[0].actor, {
    type: "user",
    id: String(admin._id),
    name: "Festival Admin",
    email: "admin@example.test",
  });
  await assert.rejects(
    auditService.listAuditRecords({ action: "not-an-action" }, admin),
    { statusCode: 400 },
  );
  await assert.rejects(
    auditService.listAuditRecords({ page: "0" }, admin),
    { statusCode: 400 },
  );
});

test("allocation audit backfill is idempotent and preserves before/after snapshots", async () => {
  const first = {
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    eventCode: event.eventCode,
    version: 1,
    venue: new mongoose.Types.ObjectId(),
    venueCode: "HALL-A",
    venueName: "Hall A",
    venueSeatCountSnapshot: 100,
    eventFormat: "Workshop",
    eventCapacitySnapshot: 25,
    programDay: "2028-03-01",
    sessionStartsAt: new Date("2028-03-01T04:00:00Z"),
    sessionEndsAt: new Date("2028-03-01T05:00:00Z"),
    timezone: "Asia/Karachi",
    changedBy: admin._id,
    festivalAt: new Date("2028-02-01T00:00:00Z"),
  };
  const second = {
    ...first,
    _id: new mongoose.Types.ObjectId(),
    version: 2,
    venue: new mongoose.Types.ObjectId(),
    venueCode: "HALL-B",
    venueName: "Hall B",
  };
  allocations = [first, second];

  const initial = await auditService.ensureAllocationAuditRecords();
  const repeated = await auditService.ensureAllocationAuditRecords();

  assert.equal(initial.created, 2);
  assert.equal(repeated.created, 0);
  assert.equal(auditRecords[1].action, "allocation_moved");
  assert.equal(auditRecords[1].before.venue.code, "HALL-A");
  assert.equal(auditRecords[1].after.venue.code, "HALL-B");
});

test("allocation audit backfill refuses incomplete version history", async () => {
  allocations = [
    {
      _id: new mongoose.Types.ObjectId(),
      event: event._id,
      eventCode: event.eventCode,
      version: 3,
      venue: new mongoose.Types.ObjectId(),
      changedBy: admin._id,
      festivalAt: new Date(),
    },
  ];

  await assert.rejects(
    auditService.ensureAllocationAuditRecords(),
    { statusCode: 409 },
  );
  assert.equal(auditRecords.length, 0);
});
