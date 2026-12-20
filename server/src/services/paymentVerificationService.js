const mongoose = require("mongoose");
const AuditRecord = require("../models/AuditRecord");
const EventEntry = require("../models/EventEntry");
const FestivalSettings = require("../models/FestivalSettings");
const Invoice = require("../models/Invoice");
const Notification = require("../models/Notification");
const PaymentSubmission = require("../models/PaymentSubmission");
const PaymentVerification = require("../models/PaymentVerification");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");

const paymentStatuses = ["pending", "verified", "rejected", "voided"];

function assertAdmin(user) {
  if (!user || user.role !== "admin") {
    throw new ApiError(403, "Only administrators can manage payment submissions");
  }
}

function assertId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, `${label} is invalid`);
  }
}

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function validateDecisionInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpectedField = Object.keys(input).find(
    (field) => !["decision", "reason", "idempotencyKey"].includes(field),
  );
  if (unexpectedField) {
    throw new ApiError(400, `Unexpected field: ${unexpectedField}`);
  }
  if (!["verified", "rejected"].includes(input.decision)) {
    throw new ApiError(400, "Decision must be verified or rejected");
  }
  if (
    typeof input.idempotencyKey !== "string" ||
    input.idempotencyKey.trim().length < 8 ||
    input.idempotencyKey.trim().length > 128
  ) {
    throw new ApiError(400, "A valid decision idempotency key is required");
  }
  if (input.reason !== undefined && typeof input.reason !== "string") {
    throw new ApiError(400, "Decision reason must be text");
  }
  const reason = input.reason?.trim() || "";
  if (input.decision === "rejected" && !reason) {
    throw new ApiError(400, "A reason is required to reject a payment");
  }
  if (reason.length > 500) {
    throw new ApiError(400, "Decision reason cannot exceed 500 characters");
  }
  if (input.decision === "verified" && reason) {
    throw new ApiError(400, "A verification decision cannot include a rejection reason");
  }

  return {
    decision: input.decision,
    reason: reason || null,
    idempotencyKey: input.idempotencyKey.trim(),
  };
}

function assertMatchingRetry(verification, submissionId, userId, input) {
  if (
    !sameId(verification.paymentSubmission, submissionId) ||
    !sameId(verification.decidedBy, userId) ||
    verification.decision !== input.decision ||
    (verification.reason || null) !== input.reason
  ) {
    throw new ApiError(409, "This idempotency key was already used for a different payment decision");
  }
  return verification;
}

function pagination(query) {
  const rawPage = query.page ?? "1";
  const rawLimit = query.limit ?? "30";
  if (!/^\d+$/.test(String(rawPage)) || !/^\d+$/.test(String(rawLimit))) {
    throw new ApiError(400, "Page and limit must be positive whole numbers");
  }
  const page = Number(rawPage);
  const requestedLimit = Number(rawLimit);
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new ApiError(400, "Page must be a positive whole number");
  }
  if (!Number.isSafeInteger(requestedLimit) || requestedLimit < 1) {
    throw new ApiError(400, "Limit must be a positive whole number");
  }
  const limit = Math.min(requestedLimit, 100);
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) {
    throw new ApiError(400, "Page is too large");
  }
  return { page, limit, skip };
}

async function listPaymentSubmissions(query, user) {
  assertAdmin(user);
  const status = query.status ?? "pending";
  if (status !== "all" && !paymentStatuses.includes(status)) {
    throw new ApiError(400, "Payment status filter is invalid");
  }
  const pageInfo = pagination(query);
  const filter = status === "all" ? {} : { status };
  const [submissions, total] = await Promise.all([
    PaymentSubmission.find(filter)
      .sort({ submittedAt: -1, _id: -1 })
      .skip(pageInfo.skip)
      .limit(pageInfo.limit),
    PaymentSubmission.countDocuments(filter),
  ]);
  const submissionIds = submissions.map(({ _id }) => _id);
  const invoiceIds = [...new Set(submissions.map(({ invoice }) => String(invoice)))];
  const entryIds = [...new Set(submissions.map(({ entry }) => String(entry)))];
  const [invoices, entries, verifications] = submissionIds.length
    ? await Promise.all([
        Invoice.find({ _id: { $in: invoiceIds } }),
        EventEntry.find({ _id: { $in: entryIds } }),
        PaymentVerification.find({
          paymentSubmission: { $in: submissionIds },
        }),
      ])
    : [[], [], []];
  const deciderIds = [
    ...new Set(
      verifications
        .filter(({ decidedBy }) => decidedBy)
        .map(({ decidedBy }) => String(decidedBy)),
    ),
  ];
  const deciders = deciderIds.length
    ? await User.find({ _id: { $in: deciderIds } }).select("_id name")
    : [];
  const invoicesById = new Map(invoices.map((item) => [String(item._id), item]));
  const entriesById = new Map(entries.map((item) => [String(item._id), item]));
  const verificationsBySubmission = new Map(
    verifications.map((item) => [String(item.paymentSubmission), item]),
  );
  const decidersById = new Map(deciders.map((item) => [String(item._id), item]));

  const payments = submissions.map((submission) => {
    const invoice = invoicesById.get(String(submission.invoice));
    const entry = entriesById.get(String(submission.entry));
    if (!invoice || !entry) {
      throw new ApiError(409, "A payment submission refers to an unavailable invoice or entry");
    }
    const verification = verificationsBySubmission.get(String(submission._id));
    const decider = verification?.decidedBy
      ? decidersById.get(String(verification.decidedBy))
      : null;
    return {
      id: String(submission._id),
      status: submission.status,
      reference: submission.reference,
      amountPkr: submission.amountPkr,
      submittedAt: submission.submittedAt,
      entry: {
        id: String(entry._id),
        eventCode: entry.eventCode,
        eventFormat: entry.eventFormat,
        status: entry.status,
        teamName: entry.teamName || null,
        roster: entry.roster.map(({ name, academicDivision }) => ({
          name,
          academicDivision,
        })),
      },
      invoice: {
        id: String(invoice._id),
        amountDuePkr: invoice.amountDuePkr,
        verifiedAmountPkr: invoice.verifiedAmountPkr,
        balancePkr: invoice.balancePkr,
        status: invoice.status,
      },
      decision: verification
        ? {
            outcome: verification.decision,
            reason: verification.reason,
            decidedBy: verification.decidedBy
              ? String(verification.decidedBy)
              : null,
            decidedByName: decider?.name || null,
            festivalAt: verification.festivalAt,
          }
        : null,
    };
  });

  return {
    payments,
    pagination: {
      page: pageInfo.page,
      limit: pageInfo.limit,
      total,
      pages: Math.ceil(total / pageInfo.limit),
    },
  };
}

async function decidePayment(submissionId, input, user) {
  assertAdmin(user);
  assertId(submissionId, "Payment submission ID");
  const decisionInput = validateDecisionInput(input);

  const performDecision = () =>
    mongoose.connection.transaction(async (session) => {
      const existingByKey = await PaymentVerification.findOne({
        actorType: "user",
        decidedBy: user._id,
        idempotencyKey: decisionInput.idempotencyKey,
      }).session(session);
      if (existingByKey) {
        return {
          verification: assertMatchingRetry(
            existingByKey,
            submissionId,
            user._id,
            decisionInput,
          ),
          replayed: true,
        };
      }

      const existingDecision = await PaymentVerification.findOne({
        paymentSubmission: submissionId,
      }).session(session);
      if (existingDecision) {
        throw new ApiError(
          409,
          `This payment was already ${existingDecision.decision}`,
        );
      }

      const submission = await PaymentSubmission.findById(submissionId).session(session);
      if (!submission) throw new ApiError(404, "Payment submission was not found");
      if (submission.status !== "pending") {
        throw new ApiError(409, "Only pending payment submissions can be decided");
      }

      const invoice = await Invoice.findOne({
        _id: submission.invoice,
        entry: submission.entry,
      }).session(session);
      const entry = await EventEntry.findById(submission.entry).session(session);
      const settings = await FestivalSettings.findOne({}).session(session);
      if (!invoice || !entry || !sameId(invoice.event, submission.event)) {
        throw new ApiError(409, "Payment submission records are inconsistent");
      }
      if (!settings?.festivalClock) {
        throw new ApiError(409, "Festival clock is not configured");
      }
      if (
        invoice.status !== "unpaid" ||
        !Number.isInteger(invoice.balancePkr) ||
        invoice.balancePkr < 1 ||
        submission.amountPkr !== invoice.balancePkr
      ) {
        throw new ApiError(409, "Invoice balance no longer matches the pending payment");
      }
      if (
        !Number.isInteger(invoice.verifiedAmountPkr) ||
        invoice.verifiedAmountPkr + submission.amountPkr > invoice.amountDuePkr
      ) {
        throw new ApiError(409, "Payment would exceed the invoice amount");
      }

      const updatedSubmission = await PaymentSubmission.findOneAndUpdate(
        { _id: submission._id, status: "pending" },
        { $set: { status: decisionInput.decision } },
        { new: true, runValidators: true, session },
      );
      if (!updatedSubmission) {
        throw new ApiError(409, "Another administrator has already decided this payment");
      }

      const before = {
        submissionStatus: "pending",
        invoiceStatus: invoice.status,
        verifiedAmountPkr: invoice.verifiedAmountPkr,
        balancePkr: invoice.balancePkr,
      };
      if (decisionInput.decision === "verified") {
        invoice.verifiedAmountPkr += submission.amountPkr;
        invoice.balancePkr -= submission.amountPkr;
        if (invoice.balancePkr === 0) invoice.status = "settled";
        await invoice.save({ session });
      }

      const [verification] = await PaymentVerification.create(
        [
          {
            paymentSubmission: submission._id,
            entry: entry._id,
            invoice: invoice._id,
            event: submission.event,
            amountPkr: submission.amountPkr,
            decision: decisionInput.decision,
            actorType: "user",
            decidedBy: user._id,
            reason: decisionInput.reason,
            submissionStatusAtDecision: "pending",
            idempotencyKey: decisionInput.idempotencyKey,
            festivalAt: settings.festivalClock,
          },
        ],
        { session },
      );

      await AuditRecord.create(
        [
          {
            event: submission.event,
            eventCode: entry.eventCode,
            action: decisionInput.decision === "verified"
              ? "payment_verified"
              : "payment_rejected",
            actorType: "user",
            actor: user._id,
            festivalAt: settings.festivalClock,
            relatedModel: "PaymentVerification",
            relatedRecord: verification._id,
            before,
            after: {
              submissionStatus: decisionInput.decision,
              invoiceStatus: invoice.status,
              verifiedAmountPkr: invoice.verifiedAmountPkr,
              balancePkr: invoice.balancePkr,
              reason: decisionInput.reason,
            },
            idempotencyKey: `pay:${String(user._id)}:${decisionInput.idempotencyKey}`,
          },
        ],
        { session },
      );

      await Notification.create(
        entry.roster.map(({ participant }) => ({
          recipient: participant,
          event: submission.event,
          eventCode: entry.eventCode,
          action: decisionInput.decision === "verified"
            ? "payment_verified"
            : "payment_rejected",
          entry: entry._id,
          ...(entry.team ? { team: entry.team, teamName: entry.teamName } : {}),
          actor: user._id,
          ...(decisionInput.reason ? { reason: decisionInput.reason } : {}),
          createdAt: settings.festivalClock,
          updatedAt: settings.festivalClock,
          dedupeKey: `payment-decision:${String(verification._id)}:${String(participant)}`,
        })),
        { session },
      );

      return { verification, replayed: false };
    });

  try {
    return await performDecision();
  } catch (error) {
    if (error.code !== 11000) throw error;

    const existing = await PaymentVerification.findOne({
      actorType: "user",
      decidedBy: user._id,
      idempotencyKey: decisionInput.idempotencyKey,
    });
    if (existing) {
      return {
        verification: assertMatchingRetry(
          existing,
          submissionId,
          user._id,
          decisionInput,
        ),
        replayed: true,
      };
    }
    const decision = await PaymentVerification.findOne({
      paymentSubmission: submissionId,
    });
    if (decision) {
      throw new ApiError(409, `This payment was already ${decision.decision}`);
    }
    throw error;
  }
}

module.exports = { decidePayment, listPaymentSubmissions };
