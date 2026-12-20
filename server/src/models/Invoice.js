const mongoose = require("mongoose");

const invoiceSchema = new mongoose.Schema(
  {
    entry: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EventEntry",
      required: true,
      immutable: true,
    },
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Event",
      required: true,
      immutable: true,
    },
    eventCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      immutable: true,
      match: [/^[A-Z0-9]+$/, "Event code may contain only uppercase letters and digits"],
    },
    eventFormat: {
      type: String,
      enum: ["Workshop", "Competition"],
      required: true,
      immutable: true,
    },
    payer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    confirmedAt: { type: Date, required: true, immutable: true },
    registrationStartsAt: { type: Date, required: true, immutable: true },
    registrationEndsAt: { type: Date, required: true, immutable: true },
    baseFeePkr: {
      type: Number,
      required: true,
      min: 0,
      max: 6000,
      validate: {
        validator: Number.isInteger,
        message: "Base fee must be a whole number of PKR",
      },
      immutable: true,
    },
    discountPercent: {
      type: Number,
      required: true,
      enum: [0, 10],
      immutable: true,
    },
    discountPkr: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Discount must be a whole number of PKR",
      },
      immutable: true,
    },
    amountDuePkr: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Amount due must be a whole number of PKR",
      },
      immutable: true,
    },
    verifiedAmountPkr: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "Verified amount must be a whole number of PKR",
      },
    },
    balancePkr: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Balance must be a whole number of PKR",
      },
    },
    voidedBalancePkr: {
      type: Number,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "Voided balance must be a whole number of PKR",
      },
    },
    status: {
      type: String,
      enum: ["unpaid", "settled", "voided"],
      required: true,
      default: "unpaid",
      index: true,
    },
    voidedAt: { type: Date, default: null },
    voidReason: { type: String, trim: true, maxlength: 500, default: null },
  },
  { timestamps: true, optimisticConcurrency: true, strict: "throw" },
);

invoiceSchema.pre("validate", function validateInvoice() {
  const registrationStartMs = this.registrationStartsAt?.getTime();
  const registrationEndMs = this.registrationEndsAt?.getTime();
  const confirmedAtMs = this.confirmedAt?.getTime();
  if (
    !Number.isFinite(registrationStartMs) ||
    !Number.isFinite(registrationEndMs) ||
    !Number.isFinite(confirmedAtMs)
  ) {
    this.invalidate("confirmedAt", "Invoice timestamps must be valid dates");
  }
  if (
    Number.isFinite(registrationStartMs) &&
    Number.isFinite(registrationEndMs) &&
    registrationEndMs <= registrationStartMs
  ) {
    this.invalidate("registrationEndsAt", "Registration must end after it starts");
  }
  if (
    Number.isFinite(confirmedAtMs) &&
    Number.isFinite(registrationStartMs) &&
    Number.isFinite(registrationEndMs) &&
    registrationEndMs > registrationStartMs
  ) {
    const confirmedAt = BigInt(confirmedAtMs);
    const startsAt = BigInt(registrationStartMs);
    const endsAt = BigInt(registrationEndMs);
    const expectedDiscountPercent =
      2n * confirmedAt < startsAt + endsAt ? 10 : 0;
    if (this.discountPercent !== expectedDiscountPercent) {
      this.invalidate(
        "discountPercent",
        "Discount eligibility must use the original confirmation time and strict window midpoint",
      );
    }
  }
  if (Number.isInteger(this.baseFeePkr) && Number.isInteger(this.discountPercent)) {
    const expectedAmountDue = Math.floor(
      (this.baseFeePkr * (100 - this.discountPercent) + 50) / 100,
    );
    const expectedDiscount = this.baseFeePkr - expectedAmountDue;
    if (this.discountPkr !== expectedDiscount) {
      this.invalidate("discountPkr", "Discount does not match the snapshotted fee and rate");
    }
    if (this.amountDuePkr !== expectedAmountDue) {
      this.invalidate("amountDuePkr", "Amount due does not match the fee less discount");
    }
  }
  if (this.verifiedAmountPkr > this.amountDuePkr) {
    this.invalidate("verifiedAmountPkr", "Verified payments cannot exceed the invoice amount");
  }
  if (this.status === "voided") {
    if (!this.voidedAt || !this.voidReason?.trim()) {
      this.invalidate("voidedAt", "Voided invoices require a time and reason");
    }
    if (this.balancePkr !== 0) {
      this.invalidate("balancePkr", "Voided invoices cannot have a collectible balance");
    }
    if (
      Number.isInteger(this.voidedBalancePkr) &&
      Number.isInteger(this.amountDuePkr) &&
      this.voidedBalancePkr !== this.amountDuePkr - this.verifiedAmountPkr
    ) {
      this.invalidate("voidedBalancePkr", "Voided balance must preserve the outstanding amount");
    }
  } else {
    if (this.voidedAt || this.voidReason || this.voidedBalancePkr !== 0) {
      this.invalidate("voidedAt", "Only voided invoices can have void metadata");
    }
    if (
      Number.isInteger(this.amountDuePkr) &&
      Number.isInteger(this.verifiedAmountPkr) &&
      this.balancePkr !== this.amountDuePkr - this.verifiedAmountPkr
    ) {
      this.invalidate("balancePkr", "Invoice balance does not match its verified amount");
    }
    const shouldBeSettled =
      this.amountDuePkr === 0 || this.verifiedAmountPkr === this.amountDuePkr;
    if ((this.status === "settled") !== shouldBeSettled) {
      this.invalidate("status", "Invoice settlement state does not match its balance");
    }
  }
});

invoiceSchema.index({ entry: 1 }, { unique: true, name: "one_invoice_per_entry" });
invoiceSchema.index({ event: 1, status: 1 });
invoiceSchema.index({ payer: 1, createdAt: -1 });

module.exports = mongoose.model("Invoice", invoiceSchema);
