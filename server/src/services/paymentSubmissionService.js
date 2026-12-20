const mongoose = require("mongoose");
const AuditRecord = require("../models/AuditRecord");
const EventEntry = require("../models/EventEntry");
const FestivalSettings = require("../models/FestivalSettings");
const Invoice = require("../models/Invoice");
const Notification = require("../models/Notification");
const PaymentSubmission = require("../models/PaymentSubmission");
const ApiError = require("../utils/ApiError");
const { normalizeReference } = require("../utils/task3ModelValidation");
const refundService = require("./refundService");

function assertParticipant(user) {
  if (!user || user.role !== "participant") {
    throw new ApiError(403, "Only participants can access entry statements or submit payments");
  }
}

function assertEntryId(entryId) {
  if (!mongoose.isValidObjectId(entryId)) {
    throw new ApiError(400, "Entry ID is invalid");
  }
}

function validateInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpectedField = Object.keys(input).find(
    (field) => !["reference", "idempotencyKey"].includes(field),
  );
  if (unexpectedField) {
    throw new ApiError(400, `Unexpected field: ${unexpectedField}`);
  }

  if (typeof input.reference !== "string") {
    throw new ApiError(400, "Payment reference is required");
  }
  const reference = input.reference.trim();
  const normalizedReference = normalizeReference(reference);
  if (!reference || reference.length > 120 || normalizedReference.length > 120) {
    throw new ApiError(400, "Payment reference must contain 1 to 120 characters");
  }
  if (
    typeof input.idempotencyKey !== "string" ||
    input.idempotencyKey.trim().length < 8 ||
    input.idempotencyKey.trim().length > 128
  ) {
    throw new ApiError(400, "A valid payment submission idempotency key is required");
  }

  return {
    reference,
    normalizedReference,
    idempotencyKey: input.idempotencyKey.trim(),
  };
}

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function assertMatchingRetry(existing, entryId, userId, normalizedReference) {
  if (
    !sameId(existing.entry, entryId) ||
    existing.normalizedReference !== normalizedReference
  ) {
    throw new ApiError(409, "This idempotency key was already used for a different payment request");
  }
  if (!sameId(existing.payer, userId)) {
    throw new ApiError(409, "This idempotency key belongs to a different payer");
  }
  return existing;
}

async function findStatementEntry(entryId, user, session) {
  const query = EventEntry.findOne({
    _id: entryId,
    "roster.participant": user._id,
  });
  const entry = await (session ? query.session(session) : query);
  if (!entry) throw new ApiError(404, "Entry was not found");
  return entry;
}

async function getEntryStatement(entryId, user) {
  assertParticipant(user);
  assertEntryId(entryId);
  const entry = await findStatementEntry(entryId, user);
  const invoice = await Invoice.findOne({ entry: entry._id });
  if (!invoice) {
    throw new ApiError(404, "No invoice is available for this entry");
  }
  const submissions = await PaymentSubmission.find({ entry: entry._id }).sort({
    submittedAt: -1,
    _id: -1,
  });
  const pendingSubmission = submissions.find(({ status }) => status === "pending");
  const canSubmit =
    sameId(invoice.payer, user._id) &&
    entry.status === "confirmed" &&
    invoice.status === "unpaid" &&
    invoice.balancePkr > 0 &&
    !pendingSubmission;

  return {
    statement: {
      entryId: String(entry._id),
      eventCode: entry.eventCode,
      eventFormat: entry.eventFormat,
      teamName: entry.teamName || null,
      entryStatus: entry.status,
      invoice: {
        id: String(invoice._id),
        confirmedAt: invoice.confirmedAt,
        baseFeePkr: invoice.baseFeePkr,
        discountPercent: invoice.discountPercent,
        discountPkr: invoice.discountPkr,
        amountDuePkr: invoice.amountDuePkr,
        verifiedAmountPkr: invoice.verifiedAmountPkr,
        balancePkr: invoice.balancePkr,
        voidedBalancePkr: invoice.voidedBalancePkr,
        voidReason: invoice.voidReason,
        status: invoice.status,
      },
      payments: submissions.map((submission) => ({
        id: String(submission._id),
        reference: submission.reference,
        amountPkr: submission.amountPkr,
        status: submission.status,
        submittedAt: submission.submittedAt,
      })),
      refund: await refundService.getEntryRefundHistory(entry._id),
      canSubmit,
      hasPendingPayment: Boolean(pendingSubmission),
    },
  };
}

async function submitPayment(entryId, input, user) {
  assertParticipant(user);
  assertEntryId(entryId);
  const submissionInput = validateInput(input);

  const createSubmission = () =>
    mongoose.connection.transaction(async (session) => {
      const existing = await PaymentSubmission.findOne({
        payer: user._id,
        idempotencyKey: submissionInput.idempotencyKey,
      }).session(session);
      if (existing) {
        return {
          paymentSubmission: assertMatchingRetry(
            existing,
            entryId,
            user._id,
            submissionInput.normalizedReference,
          ),
          replayed: true,
        };
      }

      const entry = await findStatementEntry(entryId, user, session);
      const invoice = await Invoice.findOne({ entry: entry._id }).session(session);
      if (!invoice) {
        throw new ApiError(409, "Only confirmed entries with an invoice can submit payment");
      }
      if (entry.status !== "confirmed") {
        throw new ApiError(409, "Only confirmed entries can submit payment");
      }
      if (!sameId(invoice.payer, user._id)) {
        throw new ApiError(403, "Only the recorded entrant or team captain can submit payment");
      }
      if (invoice.status === "settled" || invoice.balancePkr === 0) {
        throw new ApiError(409, "This invoice is already settled");
      }
      if (invoice.status !== "unpaid" || invoice.balancePkr < 1) {
        throw new ApiError(409, "This invoice is not accepting payment submissions");
      }

      const duplicateReference = await PaymentSubmission.findOne({
        normalizedReference: submissionInput.normalizedReference,
      }).session(session);
      if (duplicateReference) {
        throw new ApiError(
          409,
          "This payment reference has already been used; rejected references remain reserved",
        );
      }
      const pendingSubmission = await PaymentSubmission.findOne({
        entry: entry._id,
        status: "pending",
      }).session(session);
      if (pendingSubmission) {
        throw new ApiError(409, "A payment submission is already pending for this entry");
      }

      const settings = await FestivalSettings.findOne({}).session(session);
      if (!settings?.festivalClock) {
        throw new ApiError(409, "Festival clock is not configured");
      }

      invoice.increment();
      try {
        await invoice.save({ session });
      } catch (error) {
        if (error.name === "VersionError") {
          throw new ApiError(409, "Invoice changed during payment submission; retry");
        }
        throw error;
      }

      const [paymentSubmission] = await PaymentSubmission.create(
        [
          {
            entry: entry._id,
            invoice: invoice._id,
            event: invoice.event,
            payer: invoice.payer,
            reference: submissionInput.reference,
            normalizedReference: submissionInput.normalizedReference,
            amountPkr: invoice.balancePkr,
            idempotencyKey: submissionInput.idempotencyKey,
            status: "pending",
            submittedAt: settings.festivalClock,
          },
        ],
        { session },
      );

      const rosterRecipients = [
        ...new Set(entry.roster.map(({ participant }) => String(participant))),
      ];
      await Notification.create(
        rosterRecipients.map((recipient) => ({
          recipient,
          event: invoice.event,
          eventCode: invoice.eventCode,
          action: "payment_submitted",
          entry: entry._id,
          ...(entry.team ? { team: entry.team, teamName: entry.teamName } : {}),
          actor: user._id,
          createdAt: settings.festivalClock,
          updatedAt: settings.festivalClock,
          dedupeKey: `payment-submitted:${String(paymentSubmission._id)}:${recipient}`,
        })),
        { session },
      );
      await AuditRecord.create(
        [
          {
            event: invoice.event,
            eventCode: invoice.eventCode,
            action: "payment_submitted",
            actorType: "user",
            actor: user._id,
            festivalAt: settings.festivalClock,
            relatedModel: "PaymentSubmission",
            relatedRecord: paymentSubmission._id,
            after: {
              entry: entry._id,
              invoice: invoice._id,
              amountPkr: paymentSubmission.amountPkr,
              reference: paymentSubmission.reference,
            },
            idempotencyKey: `payment-submit:${submissionInput.idempotencyKey}`,
          },
        ],
        { session },
      );

      return { paymentSubmission, replayed: false };
    });

  try {
    return await createSubmission();
  } catch (error) {
    if (error.code !== 11000) throw error;

    const existing = await PaymentSubmission.findOne({
      payer: user._id,
      idempotencyKey: submissionInput.idempotencyKey,
    });
    if (existing) {
      return {
        paymentSubmission: assertMatchingRetry(
          existing,
          entryId,
          user._id,
          submissionInput.normalizedReference,
        ),
        replayed: true,
      };
    }

    if (error.keyPattern?.normalizedReference) {
      throw new ApiError(
        409,
        "This payment reference has already been used; rejected references remain reserved",
      );
    }
    if (error.keyPattern?.entry) {
      throw new ApiError(409, "A payment submission is already pending for this entry");
    }
    throw error;
  }
}

module.exports = { getEntryStatement, submitPayment };
