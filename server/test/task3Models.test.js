const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");
const Appeal = require("../src/models/Appeal");
const AppealDecision = require("../src/models/AppealDecision");
const AttendanceRecord = require("../src/models/AttendanceRecord");
const AuditRecord = require("../src/models/AuditRecord");
const Event = require("../src/models/Event");
const EventJudgeAssignment = require("../src/models/EventJudgeAssignment");
const EventSessionAllocation = require("../src/models/EventSessionAllocation");
const EvaluationSubmission = require("../src/models/EvaluationSubmission");
const Invoice = require("../src/models/Invoice");
const JudgeEvaluation = require("../src/models/JudgeEvaluation");
const Notification = require("../src/models/Notification");
const PaymentSubmission = require("../src/models/PaymentSubmission");
const PaymentVerification = require("../src/models/PaymentVerification");
const RefundEntitlement = require("../src/models/RefundEntitlement");
const RefundInstallment = require("../src/models/RefundInstallment");
const ResultPublication = require("../src/models/ResultPublication");
const Venue = require("../src/models/Venue");
const { isKarachiSessionBoundary } = require("../src/utils/task3ModelValidation");

function id() {
  return new mongoose.Types.ObjectId();
}

function namedIndex(schema, name) {
  return schema.indexes().find(([, options]) => options.name === name);
}

function venue(overrides = {}) {
  return new Venue({
    code: "  lab-01 ",
    name: "Software Lab",
    seatCount: 48,
    ...overrides,
  });
}

function allocation(overrides = {}) {
  return new EventSessionAllocation({
    event: id(),
    eventCode: "EVTCOMP001",
    version: 1,
    venue: id(),
    venueCode: "LAB-01",
    venueName: "Software Lab",
    venueSeatCountSnapshot: 48,
    eventFormat: "Competition",
    eventCapacitySnapshot: 12,
    programDay: "2027-03-19",
    sessionStartsAt: new Date("2027-03-19T04:00:00.000Z"),
    sessionEndsAt: new Date("2027-03-19T06:00:00.000Z"),
    changedBy: id(),
    festivalAt: new Date("2027-03-01T04:00:00.000Z"),
    previousVersion: null,
    ...overrides,
  });
}

function invoice(overrides = {}) {
  return new Invoice({
    entry: id(),
    event: id(),
    eventCode: "EVTWORKSHOP01",
    eventFormat: "Workshop",
    payer: id(),
    confirmedAt: new Date("2027-01-01T09:00:00.000Z"),
    registrationStartsAt: new Date("2027-01-01T08:00:00.000Z"),
    registrationEndsAt: new Date("2027-01-01T12:00:00.000Z"),
    baseFeePkr: 1001,
    discountPercent: 10,
    discountPkr: 100,
    amountDuePkr: 901,
    verifiedAmountPkr: 0,
    balancePkr: 901,
    status: "unpaid",
    ...overrides,
  });
}

function rosterMember(overrides = {}) {
  return {
    participant: id(),
    name: "Participant One",
    isCaptain: true,
    ...overrides,
  };
}

function paymentSubmission(overrides = {}) {
  return new PaymentSubmission({
    entry: id(),
    invoice: id(),
    event: id(),
    payer: id(),
    reference: " ref-123 ",
    amountPkr: 901,
    idempotencyKey: "payment-request-001",
    submittedAt: new Date("2027-01-01T10:00:00.000Z"),
    ...overrides,
  });
}

test("Task 3 models use existing User, Event, EventEntry, and Venue references", () => {
  assert.equal(EventSessionAllocation.schema.path("event").options.ref, "Event");
  assert.equal(EventSessionAllocation.schema.path("venue").options.ref, "Venue");
  assert.equal(EventSessionAllocation.schema.path("changedBy").options.ref, "User");
  assert.equal(Invoice.schema.path("entry").options.ref, "EventEntry");
  assert.equal(Invoice.schema.path("event").options.ref, "Event");
  assert.equal(PaymentSubmission.schema.path("payer").options.ref, "User");
  assert.equal(AttendanceRecord.schema.path("entry").options.ref, "EventEntry");
  assert.equal(EventJudgeAssignment.schema.path("judge").options.ref, "User");
  assert.equal(JudgeEvaluation.schema.path("assignment").options.ref, "EventJudgeAssignment");
  assert.equal(EvaluationSubmission.schema.path("evaluation").options.ref, "JudgeEvaluation");
  assert.equal(Appeal.schema.path("entry").options.ref, "EventEntry");
  assert.equal(AppealDecision.schema.path("appeal").options.ref, "Appeal");
  assert.equal(Notification.schema.path("action").options.enum.includes("event_rescheduled"), true);
  assert.equal(namedIndex(Notification.schema, "unique_notification_transition")[1].unique, true);
  assert.equal(AuditRecord.schema.path("action").options.enum.includes("waitlist_promoted"), true);
  assert.equal(AuditRecord.schema.path("action").options.enum.includes("waitlist_expired"), true);
  assert.equal(AuditRecord.schema.path("action").options.enum.includes("invitation_expired"), true);
});

test("venue and allocation schemas normalize identifiers and enforce capacity/time rules", async () => {
  const validVenue = venue();
  await validVenue.validate();
  assert.equal(validVenue.code, "LAB-01");
  await assert.rejects(venue({ seatCount: 0 }).validate());
  await assert.rejects(venue({ seatCount: 2.5 }).validate());
  await assert.rejects(venue({ status: "archived" }).validate());
  await assert.rejects(
    venue({ status: "active", archivedAt: new Date() }).validate(),
  );
  await venue({ status: "archived", archivedAt: new Date() }).validate();

  const validAllocation = allocation();
  await validAllocation.validate();
  assert.equal(validAllocation.version, 1);
  assert.equal(EventSessionAllocation.schema.path("event").options.immutable, true);
  await assert.rejects(
    allocation({ venueSeatCountSnapshot: 47 }).validate(),
  );
  await assert.rejects(
    allocation({
      sessionStartsAt: new Date("2027-03-19T04:15:00.000Z"),
    }).validate(),
  );
  await assert.rejects(
    allocation({ programDay: "2027-03-18" }).validate(),
  );
  await assert.rejects(
    allocation({
      version: 2,
      previousVersion: 1,
      sessionEndsAt: new Date("2027-03-19T04:00:00.000Z"),
    }).validate(),
  );
  assert.equal(isKarachiSessionBoundary(new Date("2027-03-19T04:00:00.000Z")), true);
  assert.equal(isKarachiSessionBoundary(new Date("2027-03-19T13:00:00.000Z")), true);
  assert.equal(isKarachiSessionBoundary(new Date("2027-03-19T13:30:00.000Z")), false);
  assert.equal(isKarachiSessionBoundary(new Date("2027-03-19T03:45:00.000Z")), false);
  assert.equal(isKarachiSessionBoundary(new Date("2027-03-19T04:00:30.000Z")), false);
  assert.equal(namedIndex(Venue.schema, "unique_venue_code")[1].unique, true);
  assert.equal(namedIndex(EventSessionAllocation.schema, "unique_event_allocation_version")[1].unique, true);
});

test("Event scheduling fields are additive and leave legacy events unscheduled", async () => {
  const event = new Event({
    eventCode: "EVTLEGACY01",
    title: "Legacy Workshop",
    description: "An existing event remains compatible.",
    format: "Workshop",
    startsAt: new Date("2027-01-01T08:00:00.000Z"),
    endsAt: new Date("2027-01-02T08:00:00.000Z"),
    venue: "Legacy free-text venue",
    capacity: 10,
    feePkr: 1000,
    createdBy: id(),
    festival: id(),
  });
  await event.validate();
  assert.equal(event.programState, "unscheduled");
  assert.equal(event.venueRef, null);
  assert.equal(event.scheduleVersion, 0);
  assert.equal(event.judgeAssignmentVersion, 0);

  event.programState = "scheduled";
  await assert.rejects(event.validate());
  event.programState = "unscheduled";
  event.sessionStartsAt = new Date("2027-01-01T04:00:00.000Z");
  await assert.rejects(event.validate());

  event.venueRef = id();
  event.programDay = "2027-01-01";
  event.sessionEndsAt = new Date("2027-01-01T05:00:00.000Z");
  event.scheduleVersion = 1;
  event.programState = "scheduled";
  await event.validate();
  event.programDay = "2027-01-02";
  await assert.rejects(event.validate());
});

test("legacy cancellation snapshots remain valid without an idempotency key", async () => {
  const event = new Event({
    eventCode: "EVTOLDCANCEL",
    title: "Previously Cancelled Event",
    description: "A historical cancellation snapshot.",
    format: "Workshop",
    startsAt: new Date("2027-01-01T08:00:00.000Z"),
    endsAt: new Date("2027-01-02T08:00:00.000Z"),
    venue: "Legacy location",
    capacity: 10,
    feePkr: 100,
    status: "cancelled",
    cancellationRecord: {
      actor: id(),
      reason: "Historical reason",
      festivalAt: new Date("2026-12-01T08:00:00.000Z"),
      eventCode: "EVTOLDCANCEL",
      title: "Previously Cancelled Event",
    },
    createdBy: id(),
    festival: id(),
  });
  await event.validate();
  assert.equal(event.cancellationRecord.idempotencyKey, null);
});

test("invoice validates the strict midpoint discount, integer balances, and one-per-entry index", async () => {
  const validInvoice = invoice();
  await validInvoice.validate();
  assert.equal(validInvoice.discountPkr, 100);
  assert.equal(Invoice.schema.path("confirmedAt").options.immutable, true);

  const midpoint = invoice({
    confirmedAt: new Date("2027-01-01T10:00:00.000Z"),
    discountPercent: 0,
    discountPkr: 0,
    amountDuePkr: 1001,
    balancePkr: 1001,
  });
  await midpoint.validate();
  await assert.rejects(
    invoice({
      confirmedAt: new Date("2027-01-01T10:00:00.000Z"),
    }).validate(),
  );
  await assert.rejects(invoice({ balancePkr: 900 }).validate());

  const freeInvoice = invoice({
    confirmedAt: new Date("2027-01-01T10:00:00.000Z"),
    baseFeePkr: 0,
    discountPercent: 0,
    discountPkr: 0,
    amountDuePkr: 0,
    balancePkr: 0,
    status: "settled",
  });
  await freeInvoice.validate();
  assert.equal(namedIndex(Invoice.schema, "one_invoice_per_entry")[1].unique, true);

  await invoice({
    baseFeePkr: 15,
    discountPkr: 1,
    amountDuePkr: 14,
    balancePkr: 14,
  }).validate();
  await assert.rejects(
    invoice({
      baseFeePkr: 15,
      discountPkr: 2,
      amountDuePkr: 13,
      balancePkr: 13,
    }).validate(),
  );
});

test("payment submissions retain normalized unique references and one pending submission per entry", async () => {
  const submission = paymentSubmission();
  await submission.validate();
  assert.equal(submission.reference, "ref-123");
  assert.equal(submission.normalizedReference, "REF-123");
  await assert.rejects(paymentSubmission({ reference: "  " }).validate());
  await assert.rejects(paymentSubmission({ amountPkr: 0 }).validate());

  assert.equal(namedIndex(PaymentSubmission.schema, "unique_festival_payment_reference")[1].unique, true);
  assert.deepEqual(
    namedIndex(PaymentSubmission.schema, "one_pending_payment_per_entry")[1]
      .partialFilterExpression,
    { status: "pending" },
  );

  const decision = new PaymentVerification({
    paymentSubmission: id(),
    entry: id(),
    invoice: id(),
    event: id(),
    amountPkr: 901,
    decision: "rejected",
    actorType: "user",
    decidedBy: id(),
    reason: "Reference could not be verified",
    submissionStatusAtDecision: "pending",
    idempotencyKey: "decision-request-001",
    festivalAt: new Date("2027-01-01T11:00:00.000Z"),
  });
  await decision.validate();
  assert.equal(PaymentVerification.schema.path("decision").options.immutable, true);
  await assert.rejects(
    new PaymentVerification({
      paymentSubmission: id(),
      entry: id(),
      invoice: id(),
      event: id(),
      amountPkr: 901,
      decision: "rejected",
      actorType: "user",
      decidedBy: id(),
      submissionStatusAtDecision: "pending",
      idempotencyKey: "decision-request-002",
      festivalAt: new Date(),
    }).validate(),
  );
});

test("attendance snapshots roster and requires complete decisions before finalization", async () => {
  const member = rosterMember();
  const record = new AttendanceRecord({
    event: id(),
    entry: id(),
    allocation: id(),
    allocationVersion: 1,
    venueCode: "LAB-01",
    venueName: "Software Lab",
    programDay: "2027-03-19",
    sessionStartsAt: new Date("2027-03-19T04:00:00.000Z"),
    sessionEndsAt: new Date("2027-03-19T05:00:00.000Z"),
    rosterSnapshot: [member],
    decisions: [
      {
        participant: member.participant,
        status: "present",
        decidedBy: id(),
        decidedAt: new Date("2027-03-19T04:00:00.000Z"),
      },
    ],
    openedBy: id(),
    openedAt: new Date("2027-03-19T04:00:00.000Z"),
  });
  await record.validate();
  assert.equal(record.state, "open");
  assert.equal(AttendanceRecord.schema.path("rosterSnapshot").options.immutable, true);

  record.state = "final";
  record.finalizedBy = id();
  record.finalizedAt = new Date("2027-03-19T05:00:00.000Z");
  await record.validate();
  record.decisions[0].status = "pending";
  record.decisions[0].decidedBy = null;
  record.decisions[0].decidedAt = null;
  await assert.rejects(record.validate());
});

test("refund entitlements preserve policy versions and refund transactions have global IDs", async () => {
  const entitlement = new RefundEntitlement({
    entry: id(),
    invoice: id(),
    event: id(),
    version: 1,
    source: "voluntary_withdrawal",
    verifiedAmountSnapshotPkr: 1001,
    percent: 70,
    entitlementPkr: 701,
    refundedBeforePkr: 0,
    state: "current",
    actorType: "user",
    actor: id(),
    festivalAt: new Date("2027-03-01T04:00:00.000Z"),
  });
  await entitlement.validate();
  await assert.rejects(
    new RefundEntitlement({
      entry: id(),
      invoice: id(),
      event: id(),
      version: 1,
      source: "voluntary_withdrawal",
      verifiedAmountSnapshotPkr: 1001,
      percent: 70,
      entitlementPkr: 700,
      refundedBeforePkr: 0,
      actorType: "user",
      actor: id(),
      festivalAt: new Date(),
    }).validate(),
  );
  assert.equal(namedIndex(RefundEntitlement.schema, "unique_refund_entitlement_version")[1].unique, true);

  const installment = new RefundInstallment({
    entry: id(),
    invoice: id(),
    event: id(),
    entitlement: id(),
    transactionId: " refund-001 ",
    amountPkr: 500,
    admin: id(),
    festivalAt: new Date(),
    idempotencyKey: "refund-request-001",
  });
  await installment.validate();
  assert.equal(installment.normalizedTransactionId, "REFUND-001");
  assert.equal(namedIndex(RefundInstallment.schema, "unique_festival_refund_transaction_id")[1].unique, true);
});

test("judge assignment and evaluation versions have scoped uniqueness and whole-score validation", async () => {
  const assignment = new EventJudgeAssignment({
    event: id(),
    judge: id(),
    slot: 1,
    assignedBy: id(),
    assignedAt: new Date(),
  });
  await assignment.validate();
  assert.equal(
    namedIndex(EventJudgeAssignment.schema, "one_active_assignment_per_event_judge")[1]
      .unique,
    true,
  );
  await assert.rejects(
    new EventJudgeAssignment({
      event: id(),
      judge: id(),
      slot: 4,
      assignedBy: id(),
      assignedAt: new Date(),
    }).validate(),
  );

  const evaluation = new JudgeEvaluation({
    event: id(),
    entry: id(),
    assignment: id(),
    judge: id(),
    draftScores: { design: 80, execution: 90 },
  });
  await evaluation.validate();
  await assert.rejects(
    new JudgeEvaluation({
      event: id(),
      entry: id(),
      assignment: id(),
      judge: id(),
      draftScores: { design: 101 },
    }).validate(),
  );

  const submission = new EvaluationSubmission({
    evaluation: evaluation._id,
    event: evaluation.event,
    entry: evaluation.entry,
    judge: evaluation.judge,
    version: 1,
    design: 80,
    execution: 90,
    impact: 70,
    submittedAt: new Date(),
  });
  await submission.validate();
  assert.equal(EvaluationSubmission.schema.path("design").options.immutable, true);
  assert.equal(namedIndex(EvaluationSubmission.schema, "unique_evaluation_submission_version")[1].unique, true);
  await assert.rejects(
    new EvaluationSubmission({
      evaluation: id(),
      event: id(),
      entry: id(),
      judge: id(),
      version: 1,
      design: 80.5,
      execution: 90,
      impact: 70,
      submittedAt: new Date(),
    }).validate(),
  );
});

test("result publications, appeal decisions, and audit records preserve immutable history", async () => {
  const participant = id();
  const entry = id();
  const event = id();
  const publication = new ResultPublication({
    event,
    eventCode: "EVTCOMP001",
    version: 1,
    publishedBy: id(),
    publishedAt: new Date(),
    rankings: [
      {
        entry,
        team: id(),
        teamName: "Team One",
        rosterSnapshot: [{ participant, name: "Captain", isCaptain: true }],
        designScoreSum: 240,
        executionScoreSum: 270,
        impactScoreSum: 210,
        weightedTotalNumerator: 24300,
        designAverage: mongoose.Types.Decimal128.fromString("80"),
        executionAverage: mongoose.Types.Decimal128.fromString("90"),
        impactAverage: mongoose.Types.Decimal128.fromString("70"),
        weightedTotal: mongoose.Types.Decimal128.fromString("81"),
        rank: 1,
      },
    ],
  });
  await publication.validate();
  publication.rankings[0].weightedTotalNumerator = 24301;
  await assert.rejects(publication.validate());
  publication.rankings[0].weightedTotalNumerator = 24300;
  await publication.validate();
  await assert.rejects(
    new ResultPublication({
      event,
      eventCode: "EVTCOMP001",
      version: 1,
      publishedBy: id(),
      publishedAt: new Date(),
      rankings: [
        {
          entry: id(),
          team: id(),
          teamName: "Team One",
          rosterSnapshot: [{ participant, name: "Captain", isCaptain: true }],
          designScoreSum: 240,
          executionScoreSum: 270,
          impactScoreSum: 210,
          weightedTotalNumerator: 24300,
          designAverage: mongoose.Types.Decimal128.fromString("80"),
          executionAverage: mongoose.Types.Decimal128.fromString("90"),
          impactAverage: mongoose.Types.Decimal128.fromString("70"),
          weightedTotal: mongoose.Types.Decimal128.fromString("81"),
          rank: 2,
        },
      ],
    }).validate(),
  );
  assert.equal(namedIndex(ResultPublication.schema, "unique_event_result_publication_version")[1].unique, true);

  const appeal = new Appeal({
    event,
    entry,
    captain: participant,
    criterion: "Design",
    grounds: "The submitted evidence was not considered in this criterion.",
    challengedPublication: publication._id,
    challengedVersion: 1,
    challengedAverage: mongoose.Types.Decimal128.fromString("80.333333"),
    firstPublishedAt: new Date(),
    submittedAt: new Date(),
  });
  await appeal.validate();
  assert.equal(namedIndex(Appeal.schema, "one_criterion_appeal_per_competition_entry")[1].unique, true);

  const decision = new AppealDecision({
    appeal: appeal._id,
    decisionVersion: 1,
    reviewedPublication: publication._id,
    reviewedPublicationVersion: 1,
    decision: "accepted",
    reason: "Review confirmed the criterion evidence was missed.",
    challengedAverage: appeal.challengedAverage,
    certifiedScore: 81,
    decidedBy: id(),
    festivalAt: new Date(),
    idempotencyKey: "appeal-decision-001",
  });
  await decision.validate();
  assert.equal(AppealDecision.schema.path("decision").options.immutable, true);

  const audit = new AuditRecord({
    event,
    eventCode: "EVTCOMP001",
    action: "results_published",
    actorType: "user",
    actor: id(),
    festivalAt: new Date(),
    relatedModel: "ResultPublication",
    relatedRecord: publication._id,
    before: { version: 0 },
    after: { version: 1 },
    idempotencyKey: "audit-result-publish-001",
  });
  await audit.validate();
  assert.equal(AuditRecord.schema.path("after").options.immutable, true);
  assert.equal(namedIndex(AuditRecord.schema, "unique_audit_idempotency_key")[1].unique, true);
});
