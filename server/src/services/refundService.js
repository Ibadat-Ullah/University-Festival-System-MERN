const mongoose = require("mongoose");
const AuditRecord = require("../models/AuditRecord");
const EventEntry = require("../models/EventEntry");
const FestivalSettings = require("../models/FestivalSettings");
const Invoice = require("../models/Invoice");
const Notification = require("../models/Notification");
const PaymentSubmission = require("../models/PaymentSubmission");
const PaymentVerification = require("../models/PaymentVerification");
const RefundEntitlement = require("../models/RefundEntitlement");
const RefundInstallment = require("../models/RefundInstallment");
const ApiError = require("../utils/ApiError");
const { normalizeReference } = require("../utils/task3ModelValidation");

function idOf(value) {
  return String(value?._id ?? value);
}

function assertAdmin(user) {
  if (!user || user.role !== "admin") {
    throw new ApiError(403, "Only administrators can manage refund installments");
  }
}

function assertEntryId(entryId) {
  if (!mongoose.isValidObjectId(entryId)) {
    throw new ApiError(400, "Entry ID is invalid");
  }
}

function roundPercentHalfUp(amountPkr, percent) {
  return Math.floor((amountPkr * percent + 50) / 100);
}

async function createWithdrawalRefund({
  entry,
  event,
  actor,
  source,
  reason,
  festivalAt,
  session,
}) {
  if (entry.status !== "confirmed") return null;
  if (!["voluntary_withdrawal", "organizer_withdrawal"].includes(source)) {
    throw new ApiError(400, "Withdrawal refund source is invalid");
  }

  const invoice = await Invoice.findOne({ entry: entry._id }).session(session);
  if (!invoice || idOf(invoice.event) !== idOf(event._id)) {
    throw new ApiError(409, "A confirmed entry must have its matching invoice before withdrawal");
  }
  if (
    !Number.isInteger(invoice.verifiedAmountPkr) ||
    invoice.verifiedAmountPkr < 0 ||
    !Number.isInteger(invoice.balancePkr) ||
    invoice.balancePkr !== invoice.amountDuePkr - invoice.verifiedAmountPkr
  ) {
    throw new ApiError(409, "Invoice balances are inconsistent; withdrawal was not applied");
  }
  if (invoice.status === "voided") {
    throw new ApiError(409, "The confirmed entry invoice has already been voided");
  }

  const existing = await RefundEntitlement.findOne({ entry: entry._id }).session(session);
  if (existing) {
    throw new ApiError(409, "A refund entitlement already exists for this entry");
  }

  const previousInstallments = await RefundInstallment.find({
    entry: entry._id,
  }).session(session);
  const refundedBeforePkr = previousInstallments.reduce(
    (total, installment) => total + installment.amountPkr,
    0,
  );
  const percent = source === "voluntary_withdrawal" ? 70 : 100;
  const entitlementPkr = roundPercentHalfUp(invoice.verifiedAmountPkr, percent);
  if (refundedBeforePkr > entitlementPkr) {
    throw new ApiError(409, "Previously refunded amounts exceed the new entitlement");
  }

  const [entitlement] = await RefundEntitlement.create(
    [
      {
        entry: entry._id,
        invoice: invoice._id,
        event: event._id,
        version: 1,
        source,
        verifiedAmountSnapshotPkr: invoice.verifiedAmountPkr,
        percent,
        entitlementPkr,
        refundedBeforePkr,
        state: "current",
        actorType: "user",
        actor,
        festivalAt,
      },
    ],
    { session },
  );

  const before = {
    invoiceStatus: invoice.status,
    verifiedAmountPkr: invoice.verifiedAmountPkr,
    balancePkr: invoice.balancePkr,
  };
  invoice.voidedBalancePkr = invoice.balancePkr;
  invoice.balancePkr = 0;
  invoice.status = "voided";
  invoice.voidedAt = festivalAt;
  invoice.voidReason = reason
    ? `Entry withdrawn: ${reason}`.slice(0, 500)
    : "Entry withdrawn by participant";
  try {
    await invoice.save({ session });
  } catch (error) {
    if (error.name === "VersionError") {
      throw new ApiError(409, "Invoice changed during withdrawal; retry the request");
    }
    throw error;
  }

  const pendingSubmission = await PaymentSubmission.findOne({
    entry: entry._id,
    status: "pending",
  }).session(session);
  if (pendingSubmission) {
    const voidedSubmission = await PaymentSubmission.findOneAndUpdate(
      { _id: pendingSubmission._id, status: "pending" },
      { $set: { status: "voided" } },
      { new: true, runValidators: true, session },
    );
    if (!voidedSubmission) {
      throw new ApiError(409, "Pending payment changed during withdrawal; retry");
    }

    const voidReason = invoice.voidReason;
    const [verification] = await PaymentVerification.create(
      [
        {
          paymentSubmission: pendingSubmission._id,
          entry: entry._id,
          invoice: invoice._id,
          event: event._id,
          amountPkr: pendingSubmission.amountPkr,
          decision: "voided",
          actorType: "user",
          decidedBy: actor,
          reason: voidReason,
          submissionStatusAtDecision: "pending",
          idempotencyKey: `withdraw:${String(entry._id)}:${String(pendingSubmission._id)}`,
          festivalAt,
        },
      ],
      { session },
    );
    await AuditRecord.create(
      [
        {
          event: event._id,
          eventCode: entry.eventCode,
          action: "payment_voided",
          actorType: "user",
          actor,
          festivalAt,
          relatedModel: "PaymentVerification",
          relatedRecord: verification._id,
          before: { submissionStatus: "pending" },
          after: { submissionStatus: "voided", reason: voidReason },
          idempotencyKey: `payment-void:${String(pendingSubmission._id)}`,
        },
      ],
      { session },
    );
  }

  await AuditRecord.create(
    [
      {
        event: event._id,
        eventCode: entry.eventCode,
        action: "refund_entitlement_changed",
        actorType: "user",
        actor,
        festivalAt,
        relatedModel: "RefundEntitlement",
        relatedRecord: entitlement._id,
        before: {
          invoiceStatus: before.invoiceStatus,
          verifiedAmountPkr: before.verifiedAmountPkr,
          balancePkr: before.balancePkr,
        },
        after: {
          source,
          verifiedAmountPkr: entitlement.verifiedAmountSnapshotPkr,
          percent,
          entitlementPkr,
          refundedBeforePkr,
          remainingPkr: entitlementPkr - refundedBeforePkr,
          invoiceStatus: invoice.status,
          voidedBalancePkr: invoice.voidedBalancePkr,
        },
        idempotencyKey: `refund-entitlement:${String(entry._id)}:1`,
      },
    ],
    { session },
  );

  await Notification.create(
    entry.roster.map(({ participant }) => ({
      recipient: participant,
      event: event._id,
      eventCode: entry.eventCode,
      action: "refund_entitlement_changed",
      entry: entry._id,
      ...(entry.team ? { team: entry.team, teamName: entry.teamName } : {}),
      actor,
      reason: `Refund entitlement: PKR ${entitlementPkr}; remaining: PKR ${entitlementPkr - refundedBeforePkr}`,
      createdAt: festivalAt,
      updatedAt: festivalAt,
      dedupeKey: `refund-entitlement:${String(entitlement._id)}:${String(participant)}`,
    })),
    { session },
  );

  return { entitlement, invoice, refundedPkr: refundedBeforePkr };
}

async function createCancellationEntitlement({
  entry,
  event,
  invoice,
  actor,
  reason,
  festivalAt,
  session,
}) {
  if (
    idOf(invoice.entry) !== idOf(entry._id) ||
    idOf(invoice.event) !== idOf(event._id) ||
    idOf(entry.event) !== idOf(event._id)
  ) {
    throw new ApiError(409, "Cancellation refund records are inconsistent");
  }
  if (
    !Number.isInteger(invoice.amountDuePkr) ||
    !Number.isInteger(invoice.verifiedAmountPkr) ||
    invoice.verifiedAmountPkr < 0 ||
    invoice.verifiedAmountPkr > invoice.amountDuePkr ||
    !Number.isInteger(invoice.balancePkr)
  ) {
    throw new ApiError(409, "Invoice amounts are inconsistent; cancellation was not applied");
  }

  const entitlements = await RefundEntitlement.find({ entry: entry._id })
    .sort({ version: 1 })
    .session(session);
  const current = entitlements.find(({ state }) => state === "current");
  const latest = entitlements[entitlements.length - 1] || null;
  const previousInstallments = await RefundInstallment.find({
    entry: entry._id,
  }).session(session);
  const refundedBeforePkr = previousInstallments.reduce(
    (total, installment) => total + installment.amountPkr,
    0,
  );
  const entitlementPkr = invoice.verifiedAmountPkr;
  if (refundedBeforePkr > entitlementPkr) {
    throw new ApiError(409, "Previously refunded amounts exceed the cancellation entitlement");
  }

  const invoiceBalance = invoice.amountDuePkr - invoice.verifiedAmountPkr;
  if (invoice.status === "voided") {
    if (
      invoice.balancePkr !== 0 ||
      invoice.voidedBalancePkr !== invoiceBalance ||
      !invoice.voidedAt ||
      !invoice.voidReason
    ) {
      throw new ApiError(409, "Voided invoice history is inconsistent");
    }
  } else {
    if (
      invoice.balancePkr !== invoiceBalance ||
      !["unpaid", "settled"].includes(invoice.status) ||
      (invoice.status === "settled" && invoiceBalance !== 0)
    ) {
      throw new ApiError(409, "Invoice balance is inconsistent; cancellation was not applied");
    }
    invoice.voidedBalancePkr = invoiceBalance;
    invoice.balancePkr = 0;
    invoice.status = "voided";
    invoice.voidedAt = festivalAt;
    invoice.voidReason = `Event cancelled: ${reason}`.slice(0, 500);
  }

  if (current) {
    current.state = "superseded";
    await current.save({ session });
  }
  invoice.increment();
  try {
    await invoice.save({ session });
  } catch (error) {
    if (error.name === "VersionError") {
      throw new ApiError(409, "Invoice changed during cancellation; retry");
    }
    throw error;
  }

  const pendingSubmissions = await PaymentSubmission.find({
    entry: entry._id,
    status: "pending",
  }).session(session);
  for (const submission of pendingSubmissions) {
    if (idOf(submission.invoice) !== idOf(invoice._id)) {
      throw new ApiError(409, "Pending payment refers to a different invoice");
    }
    const voided = await PaymentSubmission.findOneAndUpdate(
      { _id: submission._id, status: "pending" },
      { $set: { status: "voided" } },
      { new: true, runValidators: true, session },
    );
    if (!voided) {
      throw new ApiError(409, "Payment status changed during cancellation; retry");
    }
    const voidReason = `Event cancelled: ${reason}`.slice(0, 500);
    const [verification] = await PaymentVerification.create(
      [
        {
          paymentSubmission: submission._id,
          entry: entry._id,
          invoice: invoice._id,
          event: event._id,
          amountPkr: submission.amountPkr,
          decision: "voided",
          actorType: "user",
          decidedBy: actor,
          reason: voidReason,
          submissionStatusAtDecision: "pending",
          idempotencyKey: `cancel:${String(event._id)}:${String(submission._id)}`,
          festivalAt,
        },
      ],
      { session },
    );
    await AuditRecord.create(
      [
        {
          event: event._id,
          eventCode: entry.eventCode,
          action: "payment_voided",
          actorType: "user",
          actor,
          festivalAt,
          relatedModel: "PaymentVerification",
          relatedRecord: verification._id,
          before: { submissionStatus: "pending" },
          after: { submissionStatus: "voided", reason: voidReason },
          idempotencyKey: `payment-void:${String(submission._id)}`,
        },
      ],
      { session },
    );
  }

  const version = (latest?.version || 0) + 1;
  const [entitlement] = await RefundEntitlement.create(
    [
      {
        entry: entry._id,
        invoice: invoice._id,
        event: event._id,
        version,
        source: "event_cancellation",
        verifiedAmountSnapshotPkr: invoice.verifiedAmountPkr,
        percent: 100,
        entitlementPkr,
        refundedBeforePkr,
        supersedes: latest?._id || null,
        state: "current",
        actorType: "user",
        actor,
        festivalAt,
      },
    ],
    { session },
  );

  await AuditRecord.create(
    [
      {
        event: event._id,
        eventCode: entry.eventCode,
        action: "refund_entitlement_changed",
        actorType: "user",
        actor,
        festivalAt,
        relatedModel: "RefundEntitlement",
        relatedRecord: entitlement._id,
        before: {
          currentEntitlementPkr: current?.entitlementPkr ?? 0,
          refundedPkr: refundedBeforePkr,
        },
        after: {
          source: entitlement.source,
          verifiedAmountPkr: entitlement.verifiedAmountSnapshotPkr,
          percent: entitlement.percent,
          entitlementPkr,
          refundedBeforePkr,
          remainingPkr: entitlementPkr - refundedBeforePkr,
          invoiceStatus: invoice.status,
          voidedBalancePkr: invoice.voidedBalancePkr,
        },
        idempotencyKey: `refund-entitlement:${String(entry._id)}:${version}`,
      },
    ],
    { session },
  );
  await Notification.create(
    entry.roster.map(({ participant }) => ({
      recipient: participant,
      event: event._id,
      eventCode: entry.eventCode,
      action: "refund_entitlement_changed",
      entry: entry._id,
      ...(entry.team ? { team: entry.team, teamName: entry.teamName } : {}),
      actor,
      reason: `Cancellation refund entitlement: PKR ${entitlementPkr}; remaining: PKR ${entitlementPkr - refundedBeforePkr}`,
      createdAt: festivalAt,
      updatedAt: festivalAt,
      dedupeKey: `refund-entitlement:${String(entitlement._id)}:${String(participant)}`,
    })),
    { session },
  );
  return { entitlement, invoice, refundedPkr: refundedBeforePkr };
}

async function getEntryRefundHistory(entryId, session) {
  const entitlementsQuery = RefundEntitlement.find({ entry: entryId }).sort({
    version: 1,
  });
  const installmentsQuery = RefundInstallment.find({ entry: entryId }).sort({
    festivalAt: 1,
    _id: 1,
  });
  let entitlements;
  let installments;
  if (session) {
    entitlements = await entitlementsQuery.session(session);
    installments = await installmentsQuery.session(session);
  } else {
    [entitlements, installments] = await Promise.all([
      entitlementsQuery,
      installmentsQuery,
    ]);
  }
  if (!entitlements.length) return null;

  const refundedPkr = installments.reduce(
    (total, installment) => total + installment.amountPkr,
    0,
  );
  const current = entitlements.find(({ state }) => state === "current");
  if (current && refundedPkr > current.entitlementPkr) {
    throw new ApiError(409, "Refund installments exceed the current entitlement");
  }
  return {
    entitlements: entitlements.map((entitlement) => ({
      id: idOf(entitlement._id),
      version: entitlement.version,
      source: entitlement.source,
      verifiedAmountPkr: entitlement.verifiedAmountSnapshotPkr,
      percent: entitlement.percent,
      entitlementPkr: entitlement.entitlementPkr,
      refundedBeforePkr: entitlement.refundedBeforePkr,
      state: entitlement.state,
      festivalAt: entitlement.festivalAt,
    })),
    installments: installments.map((installment) => ({
      id: idOf(installment._id),
      transactionId: installment.transactionId,
      amountPkr: installment.amountPkr,
      festivalAt: installment.festivalAt,
    })),
    totalEntitlementPkr: current?.entitlementPkr ?? 0,
    refundedPkr,
    remainingPkr: current ? current.entitlementPkr - refundedPkr : 0,
    currentEntitlementPkr: current?.entitlementPkr ?? 0,
  };
}

function validateInstallmentInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpectedField = Object.keys(input).find(
    (field) => !["transactionId", "amountPkr", "idempotencyKey"].includes(field),
  );
  if (unexpectedField) throw new ApiError(400, `Unexpected field: ${unexpectedField}`);
  if (typeof input.transactionId !== "string") {
    throw new ApiError(400, "Refund transaction ID is required");
  }
  const transactionId = input.transactionId.trim();
  const normalizedTransactionId = normalizeReference(transactionId);
  if (
    !transactionId ||
    transactionId.length > 120 ||
    normalizedTransactionId.length > 120
  ) {
    throw new ApiError(400, "Refund transaction ID must contain 1 to 120 characters");
  }
  if (!Number.isSafeInteger(input.amountPkr) || input.amountPkr < 1) {
    throw new ApiError(400, "Refund amount must be a positive whole number of PKR");
  }
  if (
    typeof input.idempotencyKey !== "string" ||
    input.idempotencyKey.trim().length < 8 ||
    input.idempotencyKey.trim().length > 128
  ) {
    throw new ApiError(400, "A valid refund idempotency key is required");
  }
  return {
    transactionId,
    normalizedTransactionId,
    amountPkr: input.amountPkr,
    idempotencyKey: input.idempotencyKey.trim(),
  };
}

function assertMatchingInstallmentRetry(installment, entryId, input) {
  if (
    idOf(installment.entry) !== idOf(entryId) ||
    installment.normalizedTransactionId !== input.normalizedTransactionId ||
    installment.amountPkr !== input.amountPkr
  ) {
    throw new ApiError(409, "This idempotency key was already used for a different refund");
  }
  return installment;
}

async function recordRefundInstallment(entryId, rawInput, user) {
  assertAdmin(user);
  assertEntryId(entryId);
  const input = validateInstallmentInput(rawInput);

  const perform = () =>
    mongoose.connection.transaction(async (session) => {
      const replay = await RefundInstallment.findOne({
        admin: user._id,
        idempotencyKey: input.idempotencyKey,
      }).session(session);
      if (replay) {
        return {
          installment: assertMatchingInstallmentRetry(replay, entryId, input),
          replayed: true,
        };
      }

      const entry = await EventEntry.findById(entryId).session(session);
      if (!entry || entry.status !== "withdrawn") {
        throw new ApiError(409, "Refund installments require a withdrawn entry");
      }
      const entitlement = await RefundEntitlement.findOne({
        entry: entry._id,
        state: "current",
      }).session(session);
      if (!entitlement) {
        throw new ApiError(404, "No current refund entitlement exists for this entry");
      }
      const invoice = await Invoice.findById(entitlement.invoice).session(session);
      const settings = await FestivalSettings.findOne({}).session(session);
      if (!invoice || !settings?.festivalClock) {
        throw new ApiError(409, "Refund records or festival clock are unavailable");
      }
      if (invoice.status !== "voided") {
        throw new ApiError(409, "The entry invoice must be voided before issuing a refund");
      }

      const installments = await RefundInstallment.find({
        entry: entry._id,
      }).session(session);
      const refundedPkr = installments.reduce(
        (total, installment) => total + installment.amountPkr,
        0,
      );
      if (refundedPkr > entitlement.entitlementPkr) {
        throw new ApiError(409, "Refund history exceeds the current entitlement");
      }
      const remainingPkr = entitlement.entitlementPkr - refundedPkr;
      if (input.amountPkr > remainingPkr) {
        throw new ApiError(
          409,
          `Refund exceeds the remaining entitlement of PKR ${remainingPkr}`,
        );
      }

      invoice.increment();
      try {
        await invoice.save({ session });
      } catch (error) {
        if (error.name === "VersionError") {
          throw new ApiError(409, "Refund ledger changed; refresh and retry");
        }
        throw error;
      }
      const [installment] = await RefundInstallment.create(
        [
          {
            entry: entry._id,
            invoice: invoice._id,
            event: entitlement.event,
            entitlement: entitlement._id,
            transactionId: input.transactionId,
            normalizedTransactionId: input.normalizedTransactionId,
            amountPkr: input.amountPkr,
            admin: user._id,
            festivalAt: settings.festivalClock,
            idempotencyKey: input.idempotencyKey,
          },
        ],
        { session },
      );

      await AuditRecord.create(
        [
          {
            event: entitlement.event,
            eventCode: entry.eventCode,
            action: "refund_installment_paid",
            actorType: "user",
            actor: user._id,
            festivalAt: settings.festivalClock,
            relatedModel: "RefundInstallment",
            relatedRecord: installment._id,
            before: {
              refundedPkr,
              remainingPkr,
            },
            after: {
              amountPkr: input.amountPkr,
              refundedPkr: refundedPkr + input.amountPkr,
              remainingPkr: remainingPkr - input.amountPkr,
              transactionId: installment.transactionId,
            },
            idempotencyKey: `refund-installment:${String(user._id)}:${input.idempotencyKey}`,
          },
        ],
        { session },
      );

      await Notification.create(
        entry.roster.map(({ participant }) => ({
          recipient: participant,
          event: entitlement.event,
          eventCode: entry.eventCode,
          action: "refund_installment_paid",
          entry: entry._id,
          ...(entry.team ? { team: entry.team, teamName: entry.teamName } : {}),
          actor: user._id,
          reason: `Refund installment of PKR ${input.amountPkr} recorded; PKR ${remainingPkr - input.amountPkr} remains due`,
          createdAt: settings.festivalClock,
          updatedAt: settings.festivalClock,
          dedupeKey: `refund-installment:${String(installment._id)}:${String(participant)}`,
        })),
        { session },
      );

      return { installment, replayed: false };
    });

  try {
    return await perform();
  } catch (error) {
    if (error.code !== 11000) throw error;

    const replay = await RefundInstallment.findOne({
      admin: user._id,
      idempotencyKey: input.idempotencyKey,
    });
    if (replay) {
      return {
        installment: assertMatchingInstallmentRetry(replay, entryId, input),
        replayed: true,
      };
    }
    if (error.keyPattern?.normalizedTransactionId) {
      throw new ApiError(409, "This refund transaction ID has already been used");
    }
    const transactionCollision = await RefundInstallment.findOne({
      normalizedTransactionId: input.normalizedTransactionId,
    });
    if (transactionCollision) {
      throw new ApiError(409, "This refund transaction ID has already been used");
    }
    throw error;
  }
}

async function listRefundEntitlements(query, user) {
  assertAdmin(user);
  const rawPage = query.page ?? "1";
  const rawLimit = query.limit ?? "30";
  if (query.state !== undefined && !["current", "all"].includes(query.state)) {
    throw new ApiError(400, "Refund state filter must be current or all");
  }
  if (!/^\d+$/.test(String(rawPage)) || !/^\d+$/.test(String(rawLimit))) {
    throw new ApiError(400, "Page and limit must be positive whole numbers");
  }
  const page = Number(rawPage);
  const requestedLimit = Number(rawLimit);
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(requestedLimit) ||
    requestedLimit < 1
  ) {
    throw new ApiError(400, "Page and limit must be positive whole numbers");
  }
  const limit = Math.min(requestedLimit, 100);
  const filter = query.state === "all" ? {} : { state: "current" };
  const [entitlements, total] = await Promise.all([
    RefundEntitlement.find(filter)
      .sort({ festivalAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    RefundEntitlement.countDocuments(filter),
  ]);
  const entryIds = [...new Set(entitlements.map(({ entry }) => idOf(entry)))];
  const [entries, installments] = entryIds.length
    ? await Promise.all([
        EventEntry.find({ _id: { $in: entryIds } }),
        RefundInstallment.find({ entry: { $in: entryIds } }).sort({
          festivalAt: 1,
          _id: 1,
        }),
      ])
    : [[], []];
  const entriesById = new Map(entries.map((entry) => [idOf(entry._id), entry]));
  const installmentsByEntry = new Map();
  for (const installment of installments) {
    const key = idOf(installment.entry);
    if (!installmentsByEntry.has(key)) installmentsByEntry.set(key, []);
    installmentsByEntry.get(key).push(installment);
  }
  const refunds = entitlements.map((entitlement) => {
    const entry = entriesById.get(idOf(entitlement.entry));
    if (!entry) {
      throw new ApiError(409, "A refund entitlement refers to an unavailable entry");
    }
    const history = installmentsByEntry.get(idOf(entry._id)) || [];
    const entitlementInstallments = history.filter(
      (installment) => idOf(installment.entitlement) === idOf(entitlement._id),
    );
    const refundedPkr = (entitlement.state === "current" ? history : entitlementInstallments).reduce(
      (sum, installment) => sum + installment.amountPkr,
      0,
    );
    if (
      entitlement.state === "current" &&
      refundedPkr > entitlement.entitlementPkr
    ) {
      throw new ApiError(409, "Refund installments exceed the current entitlement");
    }
    const displayedInstallments = entitlement.state === "current"
      ? history
      : entitlementInstallments;
    return {
      id: idOf(entitlement._id),
      entryId: idOf(entry._id),
      eventCode: entry.eventCode,
      entryStatus: entry.status,
      teamName: entry.teamName || null,
      roster: entry.roster.map(({ participant, name }) => ({
        participant: idOf(participant),
        name,
      })),
      source: entitlement.source,
      version: entitlement.version,
      state: entitlement.state,
      verifiedAmountPkr: entitlement.verifiedAmountSnapshotPkr,
      percent: entitlement.percent,
      entitlementPkr: entitlement.entitlementPkr,
      refundedPkr,
      remainingPkr:
        entitlement.state === "current"
          ? entitlement.entitlementPkr - refundedPkr
          : 0,
      festivalAt: entitlement.festivalAt,
      installments: displayedInstallments.map((installment) => ({
        id: idOf(installment._id),
        transactionId: installment.transactionId,
        amountPkr: installment.amountPkr,
        festivalAt: installment.festivalAt,
      })),
    };
  });
  return {
    refunds,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

module.exports = {
  createCancellationEntitlement,
  createWithdrawalRefund,
  getEntryRefundHistory,
  listRefundEntitlements,
  recordRefundInstallment,
  roundPercentHalfUp,
};
