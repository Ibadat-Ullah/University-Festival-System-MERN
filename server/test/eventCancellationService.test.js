const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const AuditRecord = require("../src/models/AuditRecord");
const Event = require("../src/models/Event");
const EventEntry = require("../src/models/EventEntry");
const EventJudgeAssignment = require("../src/models/EventJudgeAssignment");
const FestivalSettings = require("../src/models/FestivalSettings");
const Invoice = require("../src/models/Invoice");
const Notification = require("../src/models/Notification");
const PaymentSubmission = require("../src/models/PaymentSubmission");
const PaymentVerification = require("../src/models/PaymentVerification");
const RefundEntitlement = require("../src/models/RefundEntitlement");
const RefundInstallment = require("../src/models/RefundInstallment");
const TeamInvitation = require("../src/models/TeamInvitation");
const cancellationService = require("../src/services/eventCancellationService");
const waitlistService = require("../src/services/waitlistService");

const originalTransaction = mongoose.connection.transaction;
const originalWaitlistSettlement = waitlistService.settleWaitlistsInSession;
const originals = {};
const models = [
  AuditRecord,
  Event,
  EventEntry,
  EventJudgeAssignment,
  FestivalSettings,
  Invoice,
  Notification,
  PaymentSubmission,
  PaymentVerification,
  RefundEntitlement,
  RefundInstallment,
  TeamInvitation,
];
for (const model of models) {
  originals[`${model.modelName}Save`] = model.prototype.save;
}

let settings;
let event;
let confirmedEntry;
let previouslyWithdrawnEntry;
let currentEntitlement;
let pendingSubmission;
let verifiedSubmission;
let invitation;
let judgeAssignment;
let invoices;
let entries;
let entitlements;
let installments;
let submissions;
let invitations;
let assignments;
let audits;
let notifications;
let verifications;
let settlementCalls;
let admin;
const input = {
  reason: "Venue became unavailable",
  idempotencyKey: "event-cancel-idempotency-001",
};
const festivalAt = new Date("2027-06-25T10:00:00.000Z");
const participantId = new mongoose.Types.ObjectId();

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function query(resolve) {
  const result = {
    session() {
      return result;
    },
    sort() {
      return result;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve().then(resolve).then(onFulfilled, onRejected);
    },
  };
  return result;
}

async function createDocuments(Model, values, store) {
  const documents = values.map((value) => new Model(value));
  for (const document of documents) await document.validate();
  store.push(...documents);
  return documents;
}

function makeEvent(status = "published", attendanceState = "not_open") {
  return new Event({
    _id: new mongoose.Types.ObjectId(),
    eventCode: `EVT${new mongoose.Types.ObjectId().toString().slice(-8).toUpperCase()}`,
    title: "Festival Workshop",
    description: "A test workshop for the cancellation flow.",
    format: "Workshop",
    startsAt: new Date("2027-06-20T10:00:00.000Z"),
    endsAt: new Date("2027-06-26T10:00:00.000Z"),
    venue: "Auditorium",
    capacity: 20,
    feePkr: 100,
    programState: "scheduled",
    venueRef: new mongoose.Types.ObjectId(),
    programDay: "2027-07-01",
    sessionStartsAt: new Date("2027-07-01T04:00:00.000Z"),
    sessionEndsAt: new Date("2027-07-01T05:00:00.000Z"),
    scheduleVersion: 1,
    attendanceState,
    status,
    createdBy: new mongoose.Types.ObjectId(),
    festival: settings._id,
  });
}

function makeEntry(entryStatus, id = new mongoose.Types.ObjectId()) {
  const value = {
    _id: id,
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    entrantType: "individual",
    roster: [
      {
        participant: participantId,
        name: "Festival Participant",
        email: "participant@example.test",
        academicDivision: "A",
      },
    ],
    priorityDivision: "A",
    submittedAt: festivalAt,
    status: entryStatus,
    confirmedAt: festivalAt,
  };
  if (entryStatus === "withdrawn") {
    value.withdrawal = {
      actor: new mongoose.Types.ObjectId(),
      reason: "Participant withdrew",
      at: festivalAt,
    };
  }
  return new EventEntry(value);
}

function makeInvoice(entry, verifiedAmountPkr, status = "unpaid") {
  const amountDuePkr = 90;
  const balancePkr = status === "voided" ? 0 : amountDuePkr - verifiedAmountPkr;
  return new Invoice({
    _id: new mongoose.Types.ObjectId(),
    entry: entry._id,
    event: event._id,
    eventCode: event.eventCode,
    eventFormat: "Workshop",
    payer: participantId,
    confirmedAt: new Date("2027-06-22T10:00:00.000Z"),
    registrationStartsAt: new Date("2027-06-20T10:00:00.000Z"),
    registrationEndsAt: new Date("2027-06-26T10:00:00.000Z"),
    baseFeePkr: 100,
    discountPercent: 10,
    discountPkr: 10,
    amountDuePkr,
    verifiedAmountPkr,
    balancePkr,
    voidedBalancePkr: status === "voided" ? amountDuePkr - verifiedAmountPkr : 0,
    status,
    ...(status === "voided"
      ? {
          voidedAt: festivalAt,
          voidReason: "Entry withdrawn by participant",
        }
      : {}),
  });
}

test.before(async () => {
  settings = new FestivalSettings({
    _id: new mongoose.Types.ObjectId(),
    festivalName: "Cancellation Test Festival",
    festivalStartDate: "2027-07-01",
    festivalEndDate: "2027-07-03",
    festivalClock: festivalAt,
  });
  event = makeEvent();
  confirmedEntry = makeEntry("confirmed");
  previouslyWithdrawnEntry = makeEntry("withdrawn");
  admin = { _id: new mongoose.Types.ObjectId(), role: "admin" };

  const confirmedInvoice = makeInvoice(confirmedEntry, 30);
  const withdrawnInvoice = makeInvoice(previouslyWithdrawnEntry, 60, "voided");
  invoices = [confirmedInvoice, withdrawnInvoice];
  entries = [confirmedEntry, previouslyWithdrawnEntry];
  currentEntitlement = new RefundEntitlement({
    _id: new mongoose.Types.ObjectId(),
    entry: previouslyWithdrawnEntry._id,
    invoice: withdrawnInvoice._id,
    event: event._id,
    version: 1,
    source: "voluntary_withdrawal",
    verifiedAmountSnapshotPkr: 60,
    percent: 70,
    entitlementPkr: 42,
    refundedBeforePkr: 0,
    state: "current",
    actorType: "user",
    actor: admin._id,
    festivalAt,
  });
  await currentEntitlement.validate();
  entitlements = [currentEntitlement];
  installments = [
    { entry: previouslyWithdrawnEntry._id, amountPkr: 12 },
  ];

  pendingSubmission = new PaymentSubmission({
    _id: new mongoose.Types.ObjectId(),
    entry: confirmedEntry._id,
    invoice: confirmedInvoice._id,
    event: event._id,
    payer: participantId,
    reference: "PENDING-REFERENCE",
    amountPkr: 60,
    idempotencyKey: "pending-payment-key-001",
    status: "pending",
    submittedAt: festivalAt,
  });
  verifiedSubmission = new PaymentSubmission({
    _id: new mongoose.Types.ObjectId(),
    entry: confirmedEntry._id,
    invoice: confirmedInvoice._id,
    event: event._id,
    payer: participantId,
    reference: "VERIFIED-REFERENCE",
    amountPkr: 30,
    idempotencyKey: "verified-payment-key-001",
    status: "verified",
    submittedAt: festivalAt,
  });
  await pendingSubmission.validate();
  await verifiedSubmission.validate();
  submissions = [pendingSubmission, verifiedSubmission];

  invitation = new TeamInvitation({
    _id: new mongoose.Types.ObjectId(),
    team: new mongoose.Types.ObjectId(),
    event: event._id,
    eventCode: event.eventCode,
    teamName: "Test Team",
    sender: new mongoose.Types.ObjectId(),
    senderName: "Team Captain",
    senderEmail: "captain@example.test",
    recipient: participantId,
    recipientName: "Festival Participant",
    recipientEmail: "participant@example.test",
    status: "pending",
  });
  await invitation.validate();
  invitations = [invitation];

  judgeAssignment = new EventJudgeAssignment({
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    judge: new mongoose.Types.ObjectId(),
    slot: 1,
    assignedBy: admin._id,
    assignedAt: festivalAt,
    state: "active",
  });
  await judgeAssignment.validate();
  assignments = [judgeAssignment];

  audits = [];
  notifications = [];
  verifications = [];
  settlementCalls = 0;
  mongoose.connection.transaction = (operation) =>
    operation({ inTransaction: () => true });
  waitlistService.settleWaitlistsInSession = async () => {
    assert.equal(event.status, "cancelled");
    settlementCalls += 1;
  };

  FestivalSettings.findOne = () => query(() => settings);
  FestivalSettings.updateOne = async (filter) => ({
    matchedCount:
      sameId(filter._id, settings._id) &&
      new Date(filter.festivalClock).getTime() === settings.festivalClock.getTime()
        ? 1
        : 0,
  });
  Event.findById = (id) => query(() => (sameId(event._id, id) ? event : null));
  Event.updateOne = async (filter) => ({
    matchedCount:
      sameId(filter._id, event._id) &&
      event.status === filter.status &&
      event.attendanceState === filter.attendanceState &&
      event.scheduleVersion === filter.scheduleVersion
        ? 1
        : 0,
  });
  EventEntry.find = () => query(() => entries);
  Invoice.find = () => query(() => invoices);
  EventJudgeAssignment.find = () => query(() => assignments);
  TeamInvitation.find = () => query(() => invitations);
  RefundEntitlement.find = (filter) =>
    query(() =>
      entitlements
        .filter((record) => sameId(record.entry, filter.entry))
        .sort((left, right) => left.version - right.version),
    );
  RefundInstallment.find = (filter) =>
    query(() => installments.filter((record) => sameId(record.entry, filter.entry)));
  PaymentSubmission.find = (filter) =>
    query(() =>
      submissions.filter(
        (record) =>
          sameId(record.entry, filter.entry) &&
          record.status === filter.status,
      ),
    );
  PaymentSubmission.findOneAndUpdate = async (filter, update) => {
    const record = submissions.find(
      (submission) =>
        sameId(submission._id, filter._id) &&
        submission.status === filter.status,
    );
    if (!record) return null;
    record.set(update.$set);
    return record;
  };
  TeamInvitation.findOneAndUpdate = async (filter, update) => {
    const record = invitations.find(
      (item) => sameId(item._id, filter._id) && item.status === filter.status,
    );
    if (!record) return null;
    record.set(update.$set);
    await record.validate();
    return record;
  };
  EventJudgeAssignment.findOneAndUpdate = async (filter, update) => {
    const record = assignments.find(
      (item) => sameId(item._id, filter._id) && item.state === filter.state,
    );
    if (!record) return null;
    record.set(update.$set);
    await record.validate();
    return record;
  };
  RefundEntitlement.create = async (values) =>
    createDocuments(RefundEntitlement, values, entitlements);
  PaymentVerification.create = async (values) =>
    createDocuments(PaymentVerification, values, verifications);
  AuditRecord.create = async (values) =>
    createDocuments(AuditRecord, values, audits);
  Notification.create = async (values) =>
    createDocuments(Notification, values, notifications);
  Event.prototype.save = async function saveEvent() {
    await this.validate();
    return this;
  };
  EventEntry.prototype.save = async function saveEntry() {
    await this.validate();
    return this;
  };
  Invoice.prototype.save = async function saveInvoice() {
    await this.validate();
    return this;
  };
  RefundEntitlement.prototype.save = async function saveEntitlement() {
    await this.validate();
    return this;
  };
});

test.after(() => {
  mongoose.connection.transaction = originalTransaction;
  waitlistService.settleWaitlistsInSession = originalWaitlistSettlement;
  for (const model of models) {
    model.prototype.save = originals[`${model.modelName}Save`];
  }
});

test("cancellation atomically releases the program and updates financial history", async () => {
  const result = await cancellationService.cancelEvent(event._id, input, admin);

  assert.equal(result.replayed, false);
  assert.equal(event.status, "cancelled");
  assert.equal(event.programState, "unscheduled");
  assert.equal(event.venueRef, null);
  assert.equal(event.programDay, null);
  assert.equal(event.sessionStartsAt, null);
  assert.equal(event.sessionEndsAt, null);
  assert.equal(event.cancellationRecord.reason, input.reason);
  assert.equal(confirmedEntry.status, "withdrawn");
  assert.equal(previouslyWithdrawnEntry.status, "withdrawn");
  assert.equal(invoices[0].status, "voided");
  assert.equal(invoices[0].voidedBalancePkr, 60);
  assert.equal(invoices[0].balancePkr, 0);
  assert.equal(invoices[1].status, "voided");
  assert.equal(pendingSubmission.status, "voided");
  assert.equal(verifiedSubmission.status, "verified");
  assert.equal(verifications.length, 1);
  assert.equal(verifications[0].decision, "voided");
  assert.equal(verifications[0].submissionStatusAtDecision, "pending");
  assert.equal(currentEntitlement.state, "superseded");
  const activeEntryEntitlement = entitlements.find(
    (entitlement) =>
      sameId(entitlement.entry, confirmedEntry._id) &&
      entitlement.state === "current",
  );
  assert.equal(activeEntryEntitlement.entitlementPkr, 30);
  const replacementEntitlement = entitlements.find(
    (entitlement) =>
      sameId(entitlement.entry, previouslyWithdrawnEntry._id) &&
      entitlement.state === "current",
  );
  assert.equal(replacementEntitlement.source, "event_cancellation");
  assert.equal(replacementEntitlement.entitlementPkr, 60);
  assert.equal(replacementEntitlement.refundedBeforePkr, 12);
  assert.equal(replacementEntitlement.supersedes.toString(), currentEntitlement._id.toString());
  assert.equal(invitations[0].status, "expired");
  assert.equal(assignments[0].state, "revoked");
  assert.ok(notifications.some(({ action }) => action === "event_cancelled"));
  assert.ok(audits.some(({ action }) => action === "event_cancelled"));
  assert.equal(settlementCalls, 1);

  const priorCounts = {
    entitlements: entitlements.length,
    audits: audits.length,
    notifications: notifications.length,
    verifications: verifications.length,
    settlementCalls,
  };
  const replay = await cancellationService.cancelEvent(event._id, input, admin);
  assert.equal(replay.replayed, true);
  assert.equal(entitlements.length, priorCounts.entitlements);
  assert.equal(audits.length, priorCounts.audits);
  assert.equal(notifications.length, priorCounts.notifications);
  assert.equal(verifications.length, priorCounts.verifications);
  assert.equal(settlementCalls, priorCounts.settlementCalls);
  await assert.rejects(
    cancellationService.cancelEvent(
      event._id,
      { ...input, reason: "A different reason" },
      admin,
    ),
    { statusCode: 409 },
  );
});

test("cancellation requires an administrator and must precede attendance opening", async () => {
  await assert.rejects(
    cancellationService.cancelEvent(event._id, input, {
      _id: new mongoose.Types.ObjectId(),
      role: "organizer",
    }),
    { statusCode: 403 },
  );

  const draft = makeEvent("draft");
  Event.findById = (id) =>
    query(() => (sameId(draft._id, id) ? draft : null));
  await assert.rejects(
    cancellationService.cancelEvent(draft._id, input, admin),
    { statusCode: 409 },
  );

  const attendanceOpen = makeEvent("published", "open");
  Event.findById = (id) =>
    query(() => (sameId(attendanceOpen._id, id) ? attendanceOpen : null));
  await assert.rejects(
    cancellationService.cancelEvent(attendanceOpen._id, input, admin),
    { statusCode: 409 },
  );
});
