const mongoose = require("mongoose");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const Invoice = require("../models/Invoice");
const PaymentSubmission = require("../models/PaymentSubmission");
const PaymentVerification = require("../models/PaymentVerification");
const RefundEntitlement = require("../models/RefundEntitlement");
const RefundInstallment = require("../models/RefundInstallment");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const { normalizeReference } = require("../utils/task3ModelValidation");
const refundService = require("./refundService");

const entryStatuses = ["confirmed", "waitlisted", "withdrawn", "expired"];

function idOf(value) {
  return String(value?._id ?? value);
}

function assertAdmin(user) {
  if (!user || user.role !== "admin") {
    throw new ApiError(403, "Only administrators can access financial reports");
  }
}

function assertOptionalId(value, label) {
  if (value !== undefined && value !== "") {
    if (typeof value !== "string" || !mongoose.isValidObjectId(value)) {
      throw new ApiError(400, `${label} is invalid`);
    }
    return value;
  }
  return null;
}

function addPkr(total, amount, label) {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new ApiError(409, `${label} contains an invalid whole-rupee amount`);
  }
  const next = total + amount;
  if (!Number.isSafeInteger(next)) {
    throw new ApiError(409, `${label} exceeds the supported financial range`);
  }
  return next;
}

function addSignedAmount(total, amount, label) {
  if (!Number.isSafeInteger(amount)) {
    throw new ApiError(409, `${label} contains an invalid whole-rupee amount`);
  }
  const next = total + amount;
  if (!Number.isSafeInteger(next)) {
    throw new ApiError(409, `${label} exceeds the supported financial range`);
  }
  return next;
}

function emptyEntryCounts() {
  return Object.fromEntries(entryStatuses.map((status) => [status, 0]));
}

function createReportTotals() {
  return {
    entryCounts: emptyEntryCounts(),
    verifiedReceiptsPkr: 0,
    refundsPaidPkr: 0,
    refundsOutstandingPkr: 0,
    netCashRetainedPkr: 0,
  };
}

function addReportTotals(target, report) {
  for (const status of entryStatuses) {
    target.entryCounts[status] += report.entryCounts[status];
  }
  target.verifiedReceiptsPkr = addPkr(
    target.verifiedReceiptsPkr,
    report.verifiedReceiptsPkr,
    "Verified receipts",
  );
  target.refundsPaidPkr = addPkr(
    target.refundsPaidPkr,
    report.refundsPaidPkr,
    "Refunds paid",
  );
  target.refundsOutstandingPkr = addPkr(
    target.refundsOutstandingPkr,
    report.refundsOutstandingPkr,
    "Refunds outstanding",
  );
  target.netCashRetainedPkr = addSignedAmount(
    target.netCashRetainedPkr,
    report.netCashRetainedPkr,
    "Net cash retained",
  );
}

async function getFinancialReport(query = {}, user) {
  assertAdmin(user);
  const organizerId = assertOptionalId(query.organizerId, "Organizer ID");
  const eventId = assertOptionalId(query.eventId, "Event ID");

  return mongoose.connection.transaction(
    async (session) => {
      const eventFilter = {};
      if (organizerId) eventFilter.createdBy = organizerId;
      if (eventId) eventFilter._id = eventId;
      const events = await Event.find(eventFilter)
        .select("_id eventCode title createdBy")
        .sort({ eventCode: 1 })
        .session(session);
      if (!events.length) {
        return {
          filters: { organizerId, eventId },
          reports: [],
          totals: createReportTotals(),
        };
      }

      const eventIds = events.map(({ _id }) => _id);
      const [entries, verifiedPayments, currentEntitlements, installments] =
        await Promise.all([
          EventEntry.find({ event: { $in: eventIds } })
            .select("event status")
            .session(session),
          PaymentVerification.find({
            event: { $in: eventIds },
            decision: "verified",
          })
            .select("event amountPkr")
            .session(session),
          RefundEntitlement.find({
            event: { $in: eventIds },
            state: "current",
          })
            .select("event entry entitlementPkr")
            .session(session),
          RefundInstallment.find({ event: { $in: eventIds } })
            .select("event entry amountPkr")
            .session(session),
        ]);

      const reportsByEvent = new Map(
        events.map((event) => [
          idOf(event),
          {
            event: {
              id: idOf(event),
              eventCode: event.eventCode,
              title: event.title,
              organizerId: idOf(event.createdBy),
            },
            ...createReportTotals(),
          },
        ]),
      );
      for (const entry of entries) {
        const report = reportsByEvent.get(idOf(entry.event));
        if (report && Object.hasOwn(report.entryCounts, entry.status)) {
          report.entryCounts[entry.status] += 1;
        }
      }
      for (const payment of verifiedPayments) {
        const report = reportsByEvent.get(idOf(payment.event));
        if (report) {
          report.verifiedReceiptsPkr = addPkr(
            report.verifiedReceiptsPkr,
            payment.amountPkr,
            "Verified receipts",
          );
        }
      }

      const refundedByEvent = new Map();
      const refundedByEntry = new Map();
      for (const installment of installments) {
        const eventKey = idOf(installment.event);
        const entryKey = idOf(installment.entry);
        refundedByEvent.set(
          eventKey,
          addPkr(
            refundedByEvent.get(eventKey) || 0,
            installment.amountPkr,
            "Refunds paid",
          ),
        );
        refundedByEntry.set(
          entryKey,
          addPkr(
            refundedByEntry.get(entryKey) || 0,
            installment.amountPkr,
            "Refunds paid",
          ),
        );
      }
      for (const entitlement of currentEntitlements) {
        const refunded = refundedByEntry.get(idOf(entitlement.entry)) || 0;
        const remaining = entitlement.entitlementPkr - refunded;
        if (remaining < 0) {
          throw new ApiError(409, "Refund installments exceed the current entitlement");
        }
        const report = reportsByEvent.get(idOf(entitlement.event));
        if (report) {
          report.refundsOutstandingPkr = addPkr(
            report.refundsOutstandingPkr,
            remaining,
            "Refunds outstanding",
          );
        }
      }

      const reports = [...reportsByEvent.values()];
      for (const report of reports) {
        report.refundsPaidPkr = refundedByEvent.get(report.event.id) || 0;
        report.netCashRetainedPkr =
          report.verifiedReceiptsPkr - report.refundsPaidPkr;
      }
      const totals = createReportTotals();
      for (const report of reports) addReportTotals(totals, report);
      return {
        filters: { organizerId, eventId },
        reports,
        totals,
      };
    },
    { readConcern: { level: "snapshot" } },
  );
}

async function getFinancialHistory(query = {}, user) {
  assertAdmin(user);
  const entryId = assertOptionalId(query.entryId, "Entry ID");
  const reference =
    query.reference === undefined ? "" : query.reference;
  if (typeof reference !== "string") {
    throw new ApiError(400, "Payment reference must be text");
  }
  const normalizedReference = normalizeReference(reference);
  if (
    (entryId && normalizedReference) ||
    (!entryId && !normalizedReference)
  ) {
    throw new ApiError(400, "Provide exactly one entry ID or payment reference");
  }
  if (normalizedReference.length > 120) {
    throw new ApiError(400, "Payment reference cannot exceed 120 characters");
  }

  return mongoose.connection.transaction(
    async (session) => {
      let entry;
      if (entryId) {
        entry = await EventEntry.findById(entryId).session(session);
      } else {
        const submission = await PaymentSubmission.findOne({
          normalizedReference,
        }).session(session);
        if (submission) {
          entry = await EventEntry.findById(submission.entry).session(session);
        }
      }
      if (!entry) throw new ApiError(404, "Financial history was not found");

      const [invoice, submissions, decisions, refund, event] = await Promise.all([
        Invoice.findOne({ entry: entry._id }).session(session),
        PaymentSubmission.find({ entry: entry._id })
          .sort({ submittedAt: 1, _id: 1 })
          .session(session),
        PaymentVerification.find({ entry: entry._id })
          .sort({ festivalAt: 1, _id: 1 })
          .session(session),
        refundService.getEntryRefundHistory(entry._id, session),
        Event.findById(entry.event).select("_id eventCode title createdBy").session(session),
      ]);
      if (!invoice) {
        throw new ApiError(404, "No invoice history is available for this entry");
      }
      if (!event) throw new ApiError(409, "The invoice event is unavailable");

      const actorIds = [
        ...new Set(
          decisions
            .filter(({ decidedBy }) => decidedBy)
            .map(({ decidedBy }) => idOf(decidedBy)),
        ),
      ];
      const actors = actorIds.length
        ? await User.find({ _id: { $in: actorIds } })
            .select("_id name email")
            .session(session)
        : [];
      const actorsById = new Map(actors.map((actor) => [idOf(actor), actor]));
      const decisionsBySubmission = new Map(
        decisions.map((decision) => [idOf(decision.paymentSubmission), decision]),
      );

      return {
        entry: {
          id: idOf(entry),
          eventCode: entry.eventCode,
          status: entry.status,
          teamName: entry.teamName || null,
          roster: entry.roster.map(({ participant, name, academicDivision }) => ({
            participantId: idOf(participant),
            name,
            academicDivision,
          })),
        },
        event: {
          id: idOf(event),
          eventCode: event.eventCode,
          title: event.title,
          organizerId: idOf(event.createdBy),
        },
        invoice: {
          id: idOf(invoice),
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
        payments: submissions.map((submission) => {
          const decision = decisionsBySubmission.get(idOf(submission));
          const actor = decision?.decidedBy
            ? actorsById.get(idOf(decision.decidedBy))
            : null;
          return {
            id: idOf(submission),
            reference: submission.reference,
            amountPkr: submission.amountPkr,
            status: submission.status,
            submittedAt: submission.submittedAt,
            decision: decision
              ? {
                  outcome: decision.decision,
                  reason: decision.reason,
                  actor:
                    decision.actorType === "system"
                      ? { type: "system", name: "System" }
                      : {
                          type: "user",
                          id: decision.decidedBy
                            ? idOf(decision.decidedBy)
                            : null,
                          name: actor?.name || "Former administrator",
                        },
                  festivalAt: decision.festivalAt,
                }
              : null,
          };
        }),
        refund,
      };
    },
    { readConcern: { level: "snapshot" } },
  );
}

module.exports = {
  getFinancialHistory,
  getFinancialReport,
};
