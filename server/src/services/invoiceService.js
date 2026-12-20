const Invoice = require("../models/Invoice");
const ApiError = require("../utils/ApiError");

function calculateInvoiceTerms(event, confirmedAt) {
  const startsAt = event.startsAt instanceof Date
    ? event.startsAt
    : new Date(event.startsAt);
  const endsAt = event.endsAt instanceof Date
    ? event.endsAt
    : new Date(event.endsAt);
  const confirmationTime = confirmedAt instanceof Date
    ? confirmedAt
    : new Date(confirmedAt);
  const baseFeePkr = event.feePkr;

  if (
    !Number.isInteger(baseFeePkr) ||
    baseFeePkr < 0 ||
    !Number.isFinite(startsAt.getTime()) ||
    !Number.isFinite(endsAt.getTime()) ||
    endsAt <= startsAt ||
    !Number.isFinite(confirmationTime.getTime())
  ) {
    throw new ApiError(409, "Cannot calculate an invoice from invalid event or confirmation data");
  }

  const beforeMidpoint =
    2n * BigInt(confirmationTime.getTime()) <
    BigInt(startsAt.getTime()) + BigInt(endsAt.getTime());
  const discountPercent = beforeMidpoint ? 10 : 0;
  const amountDuePkr = Math.floor(
    (baseFeePkr * (100 - discountPercent) + 50) / 100,
  );
  const discountPkr = baseFeePkr - amountDuePkr;

  return {
    baseFeePkr,
    discountPercent,
    discountPkr,
    amountDuePkr,
  };
}

async function createForConfirmedEntry(entry, event, session) {
  if (!session?.inTransaction?.()) {
    throw new ApiError(409, "Invoice creation must run in a database transaction");
  }
  if (
    entry?.status !== "confirmed" ||
    !entry.confirmedAt ||
    !event ||
    String(entry.event) !== String(event._id)
  ) {
    throw new ApiError(409, "Only a confirmed entry can receive an invoice");
  }

  const existing = await Invoice.findOne({ entry: entry._id }).session(session);
  if (existing) return existing;

  const payer = event.format === "Competition"
    ? entry.captain
    : entry.roster?.[0]?.participant;
  if (!payer) {
    throw new ApiError(409, "The confirmed entry does not identify an invoice payer");
  }

  const terms = calculateInvoiceTerms(event, entry.confirmedAt);
  const status = terms.amountDuePkr === 0 ? "settled" : "unpaid";
  const [invoice] = await Invoice.create(
    [
      {
        entry: entry._id,
        event: event._id,
        eventCode: entry.eventCode,
        eventFormat: event.format,
        payer,
        confirmedAt: entry.confirmedAt,
        registrationStartsAt: event.startsAt,
        registrationEndsAt: event.endsAt,
        ...terms,
        verifiedAmountPkr: 0,
        balancePkr: terms.amountDuePkr,
        status,
      },
    ],
    { session },
  );
  return invoice;
}

module.exports = {
  calculateInvoiceTerms,
  createForConfirmedEntry,
};
