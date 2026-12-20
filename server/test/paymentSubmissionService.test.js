const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const AuditRecord = require("../src/models/AuditRecord");
const EventEntry = require("../src/models/EventEntry");
const FestivalSettings = require("../src/models/FestivalSettings");
const Invoice = require("../src/models/Invoice");
const Notification = require("../src/models/Notification");
const PaymentSubmission = require("../src/models/PaymentSubmission");
const RefundEntitlement = require("../src/models/RefundEntitlement");
const RefundInstallment = require("../src/models/RefundInstallment");
const paymentSubmissionService = require("../src/services/paymentSubmissionService");

const originals = {
  transaction: mongoose.connection.transaction,
  entryFindOne: EventEntry.findOne,
  settingsFindOne: FestivalSettings.findOne,
  invoiceFindOne: Invoice.findOne,
  paymentFindOne: PaymentSubmission.findOne,
  paymentFind: PaymentSubmission.find,
  paymentCreate: PaymentSubmission.create,
  notificationCreate: Notification.create,
  auditCreate: AuditRecord.create,
  refundEntitlementFind: RefundEntitlement.find,
  refundInstallmentFind: RefundInstallment.find,
};

function query(resolve) {
  const result = {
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
  return result;
}

function idEquals(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function makeSubmission({
  entry,
  invoice,
  event,
  payer,
  reference,
  normalizedReference,
  amountPkr,
  idempotencyKey,
  status = "pending",
  submittedAt = new Date("2026-12-19T10:00:00.000Z"),
} = {}) {
  return new PaymentSubmission({
    entry,
    invoice,
    event,
    payer,
    reference,
    normalizedReference,
    amountPkr,
    idempotencyKey,
    status,
    submittedAt,
  });
}

let actor;
let rosterMember;
let entry;
let invoice;
let settings;
let submissions;
let notifications;
let audits;
let transactionTail;

test.before(() => {
  mongoose.connection.transaction = (work) => {
    const result = transactionTail.then(() =>
      work({ inTransaction: () => true }),
    );
    transactionTail = result.catch(() => {});
    return result;
  };
  EventEntry.findOne = (filter) =>
    query(() => {
      if (!idEquals(entry._id, filter._id)) return null;
      if (
        !entry.roster.some(({ participant }) =>
          idEquals(participant, filter["roster.participant"]),
        )
      ) {
        return null;
      }
      return entry;
    });
  FestivalSettings.findOne = () => query(() => settings);
  Invoice.findOne = (filter) =>
    query(() => (idEquals(invoice.entry, filter.entry) ? invoice : null));
  PaymentSubmission.findOne = (filter) =>
    query(() =>
      submissions.find((submission) =>
        Object.entries(filter).every(([field, value]) =>
          idEquals(submission[field], value),
        ),
      ) || null,
    );
  PaymentSubmission.find = (filter) =>
    query(() => submissions.filter((submission) => idEquals(submission.entry, filter.entry)));
  PaymentSubmission.create = async (documents) => {
    const created = [];
    for (const document of documents) {
      const submission = new PaymentSubmission(document);
      await submission.validate();
      submissions.push(submission);
      created.push(submission);
    }
    return created;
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
  RefundEntitlement.find = () => query(() => []);
  RefundInstallment.find = () => query(() => []);
});

test.after(() => {
  mongoose.connection.transaction = originals.transaction;
  EventEntry.findOne = originals.entryFindOne;
  FestivalSettings.findOne = originals.settingsFindOne;
  Invoice.findOne = originals.invoiceFindOne;
  PaymentSubmission.findOne = originals.paymentFindOne;
  PaymentSubmission.find = originals.paymentFind;
  PaymentSubmission.create = originals.paymentCreate;
  Notification.create = originals.notificationCreate;
  AuditRecord.create = originals.auditCreate;
  RefundEntitlement.find = originals.refundEntitlementFind;
  RefundInstallment.find = originals.refundInstallmentFind;
});

test.beforeEach(() => {
  actor = new mongoose.Types.ObjectId();
  rosterMember = new mongoose.Types.ObjectId();
  const entryId = new mongoose.Types.ObjectId();
  const eventId = new mongoose.Types.ObjectId();
  const invoiceId = new mongoose.Types.ObjectId();
  entry = {
    _id: entryId,
    event: eventId,
    eventCode: "EVT2026",
    eventFormat: "Competition",
    entrantType: "team",
    team: new mongoose.Types.ObjectId(),
    teamName: "Test Team",
    captain: actor,
    status: "confirmed",
    roster: [
      { participant: actor, name: "Captain" },
      { participant: rosterMember, name: "Teammate" },
    ],
  };
  invoice = {
    _id: invoiceId,
    entry: entryId,
    event: eventId,
    eventCode: "EVT2026",
    eventFormat: "Competition",
    payer: actor,
    confirmedAt: new Date("2026-12-18T10:00:00.000Z"),
    baseFeePkr: 1000,
    discountPercent: 0,
    discountPkr: 0,
    amountDuePkr: 1000,
    verifiedAmountPkr: 100,
    balancePkr: 900,
    status: "unpaid",
    version: 0,
    saveCount: 0,
    increment() {
      this.version += 1;
    },
    async save() {
      this.saveCount += 1;
    },
  };
  settings = { festivalClock: new Date("2026-12-19T10:00:00.000Z") };
  submissions = [];
  notifications = [];
  audits = [];
  transactionTail = Promise.resolve();
});

test("roster members can view statements for withdrawn entries", async () => {
  entry.status = "withdrawn";
  const { statement } = await paymentSubmissionService.getEntryStatement(
    String(entry._id),
    { _id: rosterMember, role: "participant" },
  );

  assert.equal(statement.entryStatus, "withdrawn");
  assert.equal(statement.invoice.balancePkr, 900);
  assert.equal(statement.canSubmit, false);
  assert.equal(statement.payments.length, 0);
});

test("the recorded captain can submit the full outstanding balance", async () => {
  const result = await paymentSubmissionService.submitPayment(
    String(entry._id),
    { reference: "  demo-REF-01 ", idempotencyKey: "submit-request-001" },
    { _id: actor, role: "participant" },
  );

  assert.equal(result.replayed, false);
  assert.equal(result.paymentSubmission.reference, "demo-REF-01");
  assert.equal(result.paymentSubmission.normalizedReference, "DEMO-REF-01");
  assert.equal(result.paymentSubmission.amountPkr, 900);
  assert.equal(result.paymentSubmission.status, "pending");
  assert.equal(result.paymentSubmission.submittedAt, settings.festivalClock);
  assert.equal(invoice.saveCount, 1);
  assert.equal(notifications.length, 2);
  assert.equal(audits.length, 1);
});

test("another roster member can view but cannot submit for the recorded captain", async () => {
  const { statement } = await paymentSubmissionService.getEntryStatement(
    String(entry._id),
    { _id: rosterMember, role: "participant" },
  );
  assert.equal(statement.canSubmit, false);

  await assert.rejects(
    paymentSubmissionService.submitPayment(
      String(entry._id),
      { reference: "member-ref", idempotencyKey: "member-request-001" },
      { _id: rosterMember, role: "participant" },
    ),
    { statusCode: 403 },
  );
});

test("normalized references remain reserved after rejection", async () => {
  submissions.push(
    makeSubmission({
      entry: new mongoose.Types.ObjectId(),
      invoice: new mongoose.Types.ObjectId(),
      event: new mongoose.Types.ObjectId(),
      payer: new mongoose.Types.ObjectId(),
      reference: "Used-Reference",
      normalizedReference: "USED-REFERENCE",
      amountPkr: 50,
      idempotencyKey: "previous-request",
      status: "rejected",
    }),
  );

  await assert.rejects(
    paymentSubmissionService.submitPayment(
      String(entry._id),
      { reference: " used-reference ", idempotencyKey: "new-request-001" },
      { _id: actor, role: "participant" },
    ),
    /already been used/,
  );
});

test("only one payment may be pending for an entry", async () => {
  submissions.push(
    makeSubmission({
      entry: entry._id,
      invoice: invoice._id,
      event: invoice.event,
      payer: actor,
      reference: "first-reference",
      normalizedReference: "FIRST-REFERENCE",
      amountPkr: 900,
      idempotencyKey: "first-request-001",
    }),
  );

  await assert.rejects(
    paymentSubmissionService.submitPayment(
      String(entry._id),
      { reference: "second-reference", idempotencyKey: "second-request-001" },
      { _id: actor, role: "participant" },
    ),
    /already pending/,
  );
});

test("settled invoices reject further payment submissions", async () => {
  invoice.status = "settled";
  invoice.balancePkr = 0;

  await assert.rejects(
    paymentSubmissionService.submitPayment(
      String(entry._id),
      { reference: "after-settlement", idempotencyKey: "settled-request-01" },
      { _id: actor, role: "participant" },
    ),
    /already settled/,
  );
});

test("identical idempotent retries return the original submission", async () => {
  const input = {
    reference: "retry-reference",
    idempotencyKey: "retry-request-001",
  };
  const first = await paymentSubmissionService.submitPayment(
    String(entry._id),
    input,
    { _id: actor, role: "participant" },
  );
  const second = await paymentSubmissionService.submitPayment(
    String(entry._id),
    input,
    { _id: actor, role: "participant" },
  );

  assert.equal(first.paymentSubmission._id, second.paymentSubmission._id);
  assert.equal(second.replayed, true);
  assert.equal(submissions.length, 1);
  assert.equal(notifications.length, 2);
  assert.equal(audits.length, 1);
});

test("non-participant accounts cannot submit payments", async () => {
  await assert.rejects(
    paymentSubmissionService.submitPayment(
      String(entry._id),
      { reference: "staff-reference", idempotencyKey: "staff-request-001" },
      { _id: actor, role: "organizer" },
    ),
    { statusCode: 403 },
  );
});
