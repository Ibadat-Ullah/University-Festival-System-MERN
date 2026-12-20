const assert = require("node:assert/strict");
const test = require("node:test");
const { calculateInvoiceTerms } = require("../src/services/invoiceService");

const startsAt = new Date("2027-01-01T08:00:00.000Z");
const endsAt = new Date("2027-01-01T12:00:00.000Z");

function event(feePkr) {
  return { startsAt, endsAt, feePkr };
}

test("early discount uses the strict registration midpoint boundary", () => {
  assert.deepEqual(
    calculateInvoiceTerms(event(1000), new Date("2027-01-01T09:59:00.000Z")),
    {
      baseFeePkr: 1000,
      discountPercent: 10,
      discountPkr: 100,
      amountDuePkr: 900,
    },
  );
  assert.deepEqual(
    calculateInvoiceTerms(event(1000), new Date("2027-01-01T10:00:00.000Z")),
    {
      baseFeePkr: 1000,
      discountPercent: 0,
      discountPkr: 0,
      amountDuePkr: 1000,
    },
  );
});

test("final charge rounds half up to whole PKR using integer arithmetic", () => {
  const fiveRupeeCharge = calculateInvoiceTerms(
    event(5),
    new Date("2027-01-01T09:00:00.000Z"),
  );
  assert.equal(fiveRupeeCharge.discountPkr, 0);
  assert.equal(fiveRupeeCharge.amountDuePkr, 5);

  const fifteenRupeeCharge = calculateInvoiceTerms(
    event(15),
    new Date("2027-01-01T09:00:00.000Z"),
  );
  assert.equal(fifteenRupeeCharge.discountPkr, 1);
  assert.equal(fifteenRupeeCharge.amountDuePkr, 14);

  const twentyFiveRupeeCharge = calculateInvoiceTerms(
    event(25),
    new Date("2027-01-01T09:00:00.000Z"),
  );
  assert.equal(twentyFiveRupeeCharge.amountDuePkr, 23);

  assert.equal(
    calculateInvoiceTerms(event(0), new Date("2027-01-01T09:00:00.000Z"))
      .amountDuePkr,
    0,
  );
});
