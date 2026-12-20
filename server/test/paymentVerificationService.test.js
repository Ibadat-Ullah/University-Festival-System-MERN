const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const AuditRecord = require("../src/models/AuditRecord");
const EventEntry = require("../src/models/EventEntry");
const FestivalSettings = require("../src/models/FestivalSettings");
const Invoice = require("../src/models/Invoice");
const Notification = require("../src/models/Notification");
const PaymentSubmission = require("../src/models/PaymentSubmission");
const PaymentVerification = require("../src/models/PaymentVerification");
const User = require("../src/models/User");
const paymentVerificationService = require("../src/services/paymentVerificationService");

const originals = {
  transaction: mongoose.connection.transaction,
  entryFind: EventEntry.find,
  entryFindById: EventEntry.findById,
  settingsFindOne: FestivalSettings.findOne,
  invoiceFind: Invoice.find,
  invoiceFindOne: Invoice.findOne,
  invoiceSave: Invoice.prototype.save,
  submissionFind: PaymentSubmission.find,
  submissionFindById: PaymentSubmission.findById,
  submissionFindOneAndUpdate: PaymentSubmission.findOneAndUpdate,
  submissionCountDocuments: PaymentSubmission.countDocuments,
  verificationFind: PaymentVerification.find,
  verificationFindOne: PaymentVerification.findOne,
  verificationCreate: PaymentVerification.create,
  notificationCreate: Notification.create,
  auditCreate: AuditRecord.create,
  userFind: User.find,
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

  select() {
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

let admin;
let secondAdmin;
let entry;
let invoice;
let settings;
let submission;
let entries;
let invoices;
let submissions;
let verifications;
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
  EventEntry.find = (filter) =>
    query(() => entries.filter((item) => matches(item, filter)));
  EventEntry.findById = (id) =>
    query(() => entries.find((item) => idEquals(item._id, id)) || null);
  FestivalSettings.findOne = () => query(() => settings);
  Invoice.find = (filter) =>
    query(() => invoices.filter((item) => matches(item, filter)));
  Invoice.findOne = (filter) =>
    query(() => invoices.find((item) => matches(item, filter)) || null);
  Invoice.prototype.save = async function saveInvoice() {
    await this.validate();
    invoices = invoices.map((item) =>
      idEquals(item._id, this._id) ? this : item,
    );
    invoice = this;
    return this;
  };
  PaymentSubmission.find = (filter) =>
    query(() => submissions.filter((item) => matches(item, filter)));
  PaymentSubmission.findById = (id) =>
    query(() => submissions.find((item) => idEquals(item._id, id)) || null);
  PaymentSubmission.findOneAndUpdate = (filter, update) =>
    query(async () => {
      const item = submissions.find((candidate) => matches(candidate, filter));
      if (!item) return null;
      item.status = update.$set.status;
      await item.validate();
      return item;
    });
  PaymentSubmission.countDocuments = (filter) =>
    query(() => submissions.filter((item) => matches(item, filter)).length);
  PaymentVerification.find = (filter) =>
    query(() => verifications.filter((item) => matches(item, filter)));
  PaymentVerification.findOne = (filter) =>
    query(() => verifications.find((item) => matches(item, filter)) || null);
  PaymentVerification.create = async (documents) => {
    const created = [];
    for (const document of documents) {
      const verification = new PaymentVerification(document);
      await verification.validate();
      verifications.push(verification);
      created.push(verification);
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
  User.find = (filter) =>
    query(() => [admin, secondAdmin].filter((user) => matches(user, filter)));
});

test.after(() => {
  mongoose.connection.transaction = originals.transaction;
  EventEntry.find = originals.entryFind;
  EventEntry.findById = originals.entryFindById;
  FestivalSettings.findOne = originals.settingsFindOne;
  Invoice.find = originals.invoiceFind;
  Invoice.findOne = originals.invoiceFindOne;
  Invoice.prototype.save = originals.invoiceSave;
  PaymentSubmission.find = originals.submissionFind;
  PaymentSubmission.findById = originals.submissionFindById;
  PaymentSubmission.findOneAndUpdate = originals.submissionFindOneAndUpdate;
  PaymentSubmission.countDocuments = originals.submissionCountDocuments;
  PaymentVerification.find = originals.verificationFind;
  PaymentVerification.findOne = originals.verificationFindOne;
  PaymentVerification.create = originals.verificationCreate;
  Notification.create = originals.notificationCreate;
  AuditRecord.create = originals.auditCreate;
  User.find = originals.userFind;
});

test.beforeEach(async () => {
  admin = { _id: new mongoose.Types.ObjectId(), role: "admin", name: "Admin One" };
  secondAdmin = {
    _id: new mongoose.Types.ObjectId(),
    role: "admin",
    name: "Admin Two",
  };
  const eventId = new mongoose.Types.ObjectId();
  const entryId = new mongoose.Types.ObjectId();
  const invoiceId = new mongoose.Types.ObjectId();
  entry = {
    _id: entryId,
    event: eventId,
    eventCode: "PAY2026",
    eventFormat: "Workshop",
    entrantType: "individual",
    team: null,
    status: "confirmed",
    roster: [
      {
        participant: new mongoose.Types.ObjectId(),
        name: "Participant One",
        email: "one@example.test",
        academicDivision: "A",
      },
    ],
  };
  invoice = new Invoice({
    _id: invoiceId,
    entry: entryId,
    event: eventId,
    eventCode: entry.eventCode,
    eventFormat: entry.eventFormat,
    payer: entry.roster[0].participant,
    confirmedAt: new Date("2027-01-02T00:00:00.000Z"),
    registrationStartsAt: new Date("2027-01-01T00:00:00.000Z"),
    registrationEndsAt: new Date("2027-01-03T00:00:00.000Z"),
    baseFeePkr: 1000,
    discountPercent: 0,
    discountPkr: 0,
    amountDuePkr: 1000,
    verifiedAmountPkr: 0,
    balancePkr: 1000,
    status: "unpaid",
  });
  await invoice.validate();
  settings = { festivalClock: new Date("2027-01-15T10:30:00.000Z") };
  submission = new PaymentSubmission({
    _id: new mongoose.Types.ObjectId(),
    entry: entryId,
    invoice: invoiceId,
    event: eventId,
    payer: entry.roster[0].participant,
    reference: "ref-2026-001",
    normalizedReference: "REF-2026-001",
    amountPkr: 1000,
    idempotencyKey: "payer-request-001",
    status: "pending",
    submittedAt: new Date("2027-01-14T11:00:00.000Z"),
  });
  await submission.validate();
  entries = [entry];
  invoices = [invoice];
  submissions = [submission];
  verifications = [];
  notifications = [];
  audits = [];
  transactionTail = Promise.resolve();
});

test("verification settles the invoice and records administrator and festival time", async () => {
  const result = await paymentVerificationService.decidePayment(
    String(submission._id),
    { decision: "verified", idempotencyKey: "verify-request-001" },
    admin,
  );

  assert.equal(result.replayed, false);
  assert.equal(result.verification.decision, "verified");
  assert.equal(String(result.verification.decidedBy), String(admin._id));
  assert.equal(
    result.verification.festivalAt.getTime(),
    settings.festivalClock.getTime(),
  );
  assert.equal(submission.status, "verified");
  assert.equal(invoice.verifiedAmountPkr, 1000);
  assert.equal(invoice.balancePkr, 0);
  assert.equal(invoice.status, "settled");
  assert.equal(verifications.length, 1);
  assert.equal(audits[0].action, "payment_verified");
  assert.equal(notifications.length, 1);
});

test("rejection requires a reason and leaves the invoice balance unchanged", async () => {
  await assert.rejects(
    paymentVerificationService.decidePayment(
      String(submission._id),
      { decision: "rejected", idempotencyKey: "reject-request-001" },
      admin,
    ),
    { statusCode: 400 },
  );

  const result = await paymentVerificationService.decidePayment(
    String(submission._id),
    {
      decision: "rejected",
      reason: "Reference could not be confirmed",
      idempotencyKey: "reject-request-001",
    },
    admin,
  );

  assert.equal(result.verification.reason, "Reference could not be confirmed");
  assert.equal(submission.status, "rejected");
  assert.equal(invoice.verifiedAmountPkr, 0);
  assert.equal(invoice.balancePkr, 1000);
  assert.equal(invoice.status, "unpaid");
  assert.equal(audits[0].action, "payment_rejected");
  assert.equal(notifications[0].reason, "Reference could not be confirmed");
});

test("same decision retries replay once; a different request cannot decide it again", async () => {
  const input = {
    decision: "verified",
    idempotencyKey: "verify-retry-001",
  };
  const first = await paymentVerificationService.decidePayment(
    String(submission._id),
    input,
    admin,
  );
  const retry = await paymentVerificationService.decidePayment(
    String(submission._id),
    input,
    admin,
  );

  assert.equal(retry.replayed, true);
  assert.equal(retry.verification._id, first.verification._id);
  assert.equal(verifications.length, 1);
  assert.equal(audits.length, 1);
  assert.equal(notifications.length, 1);
  await assert.rejects(
    paymentVerificationService.decidePayment(
      String(submission._id),
      { decision: "verified", idempotencyKey: "different-request-01" },
      secondAdmin,
    ),
    { statusCode: 409 },
  );
});

test("simultaneous administrators cannot decide one submission twice", async () => {
  const outcomes = await Promise.allSettled([
    paymentVerificationService.decidePayment(
      String(submission._id),
      { decision: "verified", idempotencyKey: "admin-one-request-001" },
      admin,
    ),
    paymentVerificationService.decidePayment(
      String(submission._id),
      {
        decision: "rejected",
        reason: "Competing decision",
        idempotencyKey: "admin-two-request-001",
      },
      secondAdmin,
    ),
  ]);

  assert.equal(outcomes.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(outcomes.filter(({ status }) => status === "rejected").length, 1);
  assert.equal(verifications.length, 1);
  assert.equal(audits.length, 1);
  assert.equal(notifications.length, 1);
  if (submission.status === "verified") {
    assert.equal(invoice.status, "settled");
    assert.equal(invoice.balancePkr, 0);
  } else {
    assert.equal(submission.status, "rejected");
    assert.equal(invoice.status, "unpaid");
    assert.equal(invoice.balancePkr, 1000);
  }
});

test("administrators can inspect pending submissions and immutable decision history", async () => {
  const pending = await paymentVerificationService.listPaymentSubmissions(
    { status: "pending" },
    admin,
  );
  assert.equal(pending.payments.length, 1);
  assert.equal(pending.payments[0].entry.eventCode, "PAY2026");
  assert.equal(pending.payments[0].reference, "ref-2026-001");
  assert.equal(pending.payments[0].invoice.balancePkr, 1000);

  await paymentVerificationService.decidePayment(
    String(submission._id),
    { decision: "verified", idempotencyKey: "history-request-001" },
    admin,
  );
  const history = await paymentVerificationService.listPaymentSubmissions(
    { status: "all" },
    admin,
  );
  assert.equal(history.payments.length, 1);
  assert.equal(history.payments[0].decision.outcome, "verified");
  assert.equal(history.payments[0].decision.decidedByName, "Admin One");
});

test("non-administrators cannot review payment submissions", async () => {
  await assert.rejects(
    paymentVerificationService.listPaymentSubmissions(
      { status: "pending" },
      { _id: admin._id, role: "organizer" },
    ),
    { statusCode: 403 },
  );
  await assert.rejects(
    paymentVerificationService.decidePayment(
      String(submission._id),
      { decision: "verified", idempotencyKey: "not-admin-request-01" },
      { _id: admin._id, role: "organizer" },
    ),
    { statusCode: 403 },
  );
});
