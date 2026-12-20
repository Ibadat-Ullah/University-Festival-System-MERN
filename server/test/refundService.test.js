const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const AuditRecord = require("../src/models/AuditRecord");
const EventEntry = require("../src/models/EventEntry");
const FestivalSettings = require("../src/models/FestivalSettings");
const Invoice = require("../src/models/Invoice");
const Notification = require("../src/models/Notification");
const RefundEntitlement = require("../src/models/RefundEntitlement");
const RefundInstallment = require("../src/models/RefundInstallment");
const refundService = require("../src/services/refundService");

const originals = {
  transaction: mongoose.connection.transaction,
  entryFindById: EventEntry.findById,
  entryFind: EventEntry.find,
  entitlementFind: RefundEntitlement.find,
  entitlementFindOne: RefundEntitlement.findOne,
  entitlementCountDocuments: RefundEntitlement.countDocuments,
  installmentFindOne: RefundInstallment.findOne,
  installmentFind: RefundInstallment.find,
  installmentCreate: RefundInstallment.create,
  invoiceFindById: Invoice.findById,
  invoiceSave: Invoice.prototype.save,
  settingsFindOne: FestivalSettings.findOne,
  auditCreate: AuditRecord.create,
  notificationCreate: Notification.create,
};

function query(resolve) {
  let skip = 0;
  let limit = Infinity;
  let sortFields = null;
  return {
    session() {
      return this;
    },
    sort(fields) {
      sortFields = fields;
      return this;
    },
    skip(value) {
      skip = value;
      return this;
    },
    limit(value) {
      limit = value;
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve()
        .then(resolve)
        .then((result) => {
          if (Array.isArray(result) && sortFields) {
            result.sort((left, right) => {
              for (const [field, direction] of Object.entries(sortFields)) {
                if (String(left[field]) === String(right[field])) continue;
                return (left[field] < right[field] ? -1 : 1) * direction;
              }
              return 0;
            });
          }
          return Array.isArray(result) ? result.slice(skip, skip + limit) : result;
        })
        .then(onFulfilled, onRejected);
    },
  };
}

function matches(document, filter) {
  return Object.entries(filter).every(([field, expected]) => {
    const actual = document[field];
    if (expected && typeof expected === "object" && "$in" in expected) {
      return expected.$in.some((candidate) => String(candidate) === String(actual));
    }
    return String(actual?._id ?? actual) === String(expected?._id ?? expected);
  });
}

let admin;
let event;
let entry;
let invoice;
let entitlement;
let settings;
let installments;
let audits;
let notifications;
let transactionTail;

test.before(() => {
  mongoose.connection.transaction = (work) => {
    const result = transactionTail.then(() =>
      work({ inTransaction: () => true }),
    );
    transactionTail = result.catch(() => {});
    return result;
  };
  EventEntry.findById = (id) => query(() =>
    String(entry._id) === String(id) ? entry : null,
  );
  EventEntry.find = (filter) => query(() =>
    filter._id?.$in?.some((id) => String(id) === String(entry._id)) ? [entry] : [],
  );
  RefundEntitlement.find = (filter) => query(() =>
    matches(entitlement, filter) ? [entitlement] : [],
  );
  RefundEntitlement.countDocuments = (filter) =>
    query(() => (matches(entitlement, filter) ? 1 : 0));
  RefundEntitlement.findOne = (filter) => query(() =>
    matches(entitlement, filter) ? entitlement : null,
  );
  RefundInstallment.findOne = (filter) => query(() =>
    installments.find((item) => matches(item, filter)) || null,
  );
  RefundInstallment.find = (filter) => query(() =>
    installments.filter((item) => matches(item, filter)),
  );
  RefundInstallment.create = async (documents) => {
    const created = [];
    for (const document of documents) {
      const installment = new RefundInstallment(document);
      await installment.validate();
      if (installments.some(
        (existing) =>
          existing.normalizedTransactionId === installment.normalizedTransactionId,
      )) {
        const duplicate = new Error("duplicate normalized refund transaction");
        duplicate.code = 11000;
        duplicate.keyPattern = { normalizedTransactionId: 1 };
        throw duplicate;
      }
      installments.push(installment);
      created.push(installment);
    }
    return created;
  };
  Invoice.findById = (id) => query(() =>
    String(invoice._id) === String(id) ? invoice : null,
  );
  Invoice.prototype.save = async function saveInvoice() {
    await this.validate();
    return this;
  };
  FestivalSettings.findOne = () => query(() => settings);
  AuditRecord.create = async (documents) => {
    const created = documents.map((document) => new AuditRecord(document));
    for (const audit of created) await audit.validate();
    audits.push(...created);
    return created;
  };
  Notification.create = async (documents) => {
    const created = documents.map((document) => new Notification(document));
    for (const notification of created) await notification.validate();
    notifications.push(...created);
    return created;
  };
});

test.after(() => {
  mongoose.connection.transaction = originals.transaction;
  EventEntry.findById = originals.entryFindById;
  EventEntry.find = originals.entryFind;
  RefundEntitlement.find = originals.entitlementFind;
  RefundEntitlement.findOne = originals.entitlementFindOne;
  RefundEntitlement.countDocuments = originals.entitlementCountDocuments;
  RefundInstallment.findOne = originals.installmentFindOne;
  RefundInstallment.find = originals.installmentFind;
  RefundInstallment.create = originals.installmentCreate;
  Invoice.findById = originals.invoiceFindById;
  Invoice.prototype.save = originals.invoiceSave;
  FestivalSettings.findOne = originals.settingsFindOne;
  AuditRecord.create = originals.auditCreate;
  Notification.create = originals.notificationCreate;
});

test.beforeEach(() => {
  admin = { _id: new mongoose.Types.ObjectId(), role: "admin" };
  event = {
    _id: new mongoose.Types.ObjectId(),
    eventCode: "REFUND01",
  };
  const participant = new mongoose.Types.ObjectId();
  entry = new EventEntry({
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    entrantType: "individual",
    roster: [{
      participant,
      name: "Refund Participant",
      email: "refund@example.com",
      academicDivision: "A",
    }],
    priorityDivision: "A",
    submittedAt: new Date("2026-12-01T10:00:00.000Z"),
    status: "withdrawn",
    confirmedAt: new Date("2026-12-01T10:01:00.000Z"),
    withdrawal: {
      actor: participant,
      reason: "",
      at: new Date("2026-12-01T11:00:00.000Z"),
    },
  });
  invoice = new Invoice({
    _id: new mongoose.Types.ObjectId(),
    entry: entry._id,
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    payer: participant,
    confirmedAt: new Date("2026-12-01T10:01:00.000Z"),
    registrationStartsAt: new Date("2026-12-01T10:00:00.000Z"),
    registrationEndsAt: new Date("2026-12-02T10:00:00.000Z"),
    baseFeePkr: 100,
    discountPercent: 10,
    discountPkr: 10,
    amountDuePkr: 90,
    verifiedAmountPkr: 80,
    balancePkr: 0,
    voidedBalancePkr: 10,
    status: "voided",
    voidedAt: new Date("2026-12-01T11:00:00.000Z"),
    voidReason: "Entry withdrawn",
  });
  entitlement = new RefundEntitlement({
    _id: new mongoose.Types.ObjectId(),
    entry: entry._id,
    invoice: invoice._id,
    event: event._id,
    version: 1,
    source: "voluntary_withdrawal",
    verifiedAmountSnapshotPkr: 80,
    percent: 70,
    entitlementPkr: 56,
    refundedBeforePkr: 0,
    state: "current",
    actorType: "user",
    actor: participant,
    festivalAt: new Date("2026-12-01T11:00:00.000Z"),
  });
  settings = {
    festivalClock: new Date("2026-12-01T12:00:00.000Z"),
  };
  installments = [];
  audits = [];
  notifications = [];
  transactionTail = Promise.resolve();
});

function input(transactionId, amountPkr, idempotencyKey) {
  return { transactionId, amountPkr, idempotencyKey };
}

test("refund percentages round half-up to whole PKR", () => {
  assert.equal(refundService.roundPercentHalfUp(5, 70), 4);
});

test("refund installments reconcile totals and matching retries do not duplicate records", async () => {
  installments.push(new RefundInstallment({
    entry: entry._id,
    invoice: invoice._id,
    event: event._id,
    entitlement: entitlement._id,
    transactionId: "prior-refund",
    amountPkr: 10,
    admin: admin._id,
    festivalAt: new Date("2026-12-01T11:30:00.000Z"),
    idempotencyKey: "prior-refund-key",
  }));

  const result = await refundService.recordRefundInstallment(
    String(entry._id),
    input("refund-transaction-1", 46, "refund-key-123"),
    admin,
  );
  assert.equal(result.replayed, false);
  assert.equal(result.installment.amountPkr, 46);
  assert.equal(installments.reduce((sum, item) => sum + item.amountPkr, 0), 56);
  assert.equal(audits.length, 1);
  assert.equal(notifications.length, 1);

  const retry = await refundService.recordRefundInstallment(
    String(entry._id),
    input("refund-transaction-1", 46, "refund-key-123"),
    admin,
  );
  assert.equal(retry.replayed, true);
  assert.equal(installments.length, 2);
});

test("participant refund statements and administrator ledger expose reconciled amounts", async () => {
  installments.push(new RefundInstallment({
    entry: entry._id,
    invoice: invoice._id,
    event: event._id,
    entitlement: entitlement._id,
    transactionId: "prior-refund",
    amountPkr: 10,
    admin: admin._id,
    festivalAt: new Date("2026-12-01T11:30:00.000Z"),
    idempotencyKey: "prior-refund-key",
  }));

  const statement = await refundService.getEntryRefundHistory(entry._id);
  assert.equal(statement.currentEntitlementPkr, 56);
  assert.equal(statement.refundedPkr, 10);
  assert.equal(statement.remainingPkr, 46);
  assert.equal(statement.installments[0].transactionId, "prior-refund");

  const result = await refundService.listRefundEntitlements({}, admin);
  assert.equal(result.refunds.length, 1);
  assert.equal(result.refunds[0].remainingPkr, 46);
  assert.equal(result.refunds[0].roster[0].name, "Refund Participant");
});

test("concurrent installments cannot exceed the remaining entitlement", async () => {
  installments.push(new RefundInstallment({
    entry: entry._id,
    invoice: invoice._id,
    event: event._id,
    entitlement: entitlement._id,
    transactionId: "prior-refund",
    amountPkr: 10,
    admin: admin._id,
    festivalAt: new Date("2026-12-01T11:30:00.000Z"),
    idempotencyKey: "prior-refund-key",
  }));

  const results = await Promise.allSettled([
    refundService.recordRefundInstallment(
      String(entry._id),
      input("refund-transaction-2", 30, "refund-key-234"),
      admin,
    ),
    refundService.recordRefundInstallment(
      String(entry._id),
      input("refund-transaction-3", 20, "refund-key-345"),
      admin,
    ),
  ]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(results.filter(({ status }) => status === "rejected").length, 1);
  assert.ok(installments.reduce((sum, item) => sum + item.amountPkr, 0) <= 56);
});

test("cancellation entitlement replaces prior policy and preserves refund caps", async () => {
  const priorEntitlement = entitlement;
  const priorInstallment = new RefundInstallment({
    entry: entry._id,
    invoice: invoice._id,
    event: event._id,
    entitlement: priorEntitlement._id,
    transactionId: "withdrawal-refund-20",
    amountPkr: 20,
    admin: admin._id,
    festivalAt: new Date("2026-12-01T11:30:00.000Z"),
    idempotencyKey: "withdrawal-refund-key-001",
  });
  await priorInstallment.validate();
  installments.push(priorInstallment);
  priorEntitlement.state = "superseded";
  entitlement = new RefundEntitlement({
    _id: new mongoose.Types.ObjectId(),
    entry: entry._id,
    invoice: invoice._id,
    event: event._id,
    version: 2,
    source: "event_cancellation",
    verifiedAmountSnapshotPkr: 80,
    percent: 100,
    entitlementPkr: 80,
    refundedBeforePkr: 20,
    supersedes: priorEntitlement._id,
    state: "current",
    actorType: "user",
    actor: admin._id,
    festivalAt: settings.festivalClock,
  });
  await entitlement.validate();

  const result = await refundService.recordRefundInstallment(
    String(entry._id),
    input("cancellation-refund-60", 60, "cancellation-refund-key"),
    admin,
  );
  assert.equal(result.installment.amountPkr, 60);
  const statement = await refundService.getEntryRefundHistory(entry._id);
  assert.equal(statement.currentEntitlementPkr, 80);
  assert.equal(statement.refundedPkr, 80);
  assert.equal(statement.remainingPkr, 0);
  await assert.rejects(
    refundService.recordRefundInstallment(
      String(entry._id),
      input("cancellation-refund-extra", 1, "cancellation-refund-extra-key"),
      admin,
    ),
    { statusCode: 409 },
  );
});

test("duplicate normalized refund transaction IDs and unauthorized installment submissions are rejected", async () => {
  await refundService.recordRefundInstallment(
    String(entry._id),
    input("Refund-XYZ", 20, "refund-key-456"),
    admin,
  );
  await assert.rejects(
    refundService.recordRefundInstallment(
      String(entry._id),
      input(" refund-xyz ", 10, "refund-key-567"),
      admin,
    ),
    (error) => error.statusCode === 409,
  );
  await assert.rejects(
    refundService.recordRefundInstallment(
      String(entry._id),
      input("refund-unauthorized", 1, "refund-key-678"),
      { _id: new mongoose.Types.ObjectId(), role: "organizer" },
    ),
    (error) => error.statusCode === 403,
  );
});
