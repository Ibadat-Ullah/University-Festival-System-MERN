const mongoose = require("mongoose");
const { normalizeReference } = require("../utils/task3ModelValidation");

const refundInstallmentSchema = new mongoose.Schema(
  {
    entry: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EventEntry",
      required: true,
      immutable: true,
    },
    invoice: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Invoice",
      required: true,
      immutable: true,
    },
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Event",
      required: true,
      immutable: true,
    },
    entitlement: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RefundEntitlement",
      required: true,
      immutable: true,
    },
    transactionId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      immutable: true,
    },
    normalizedTransactionId: {
      type: String,
      required: true,
      maxlength: 120,
      immutable: true,
    },
    amountPkr: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Refund installment must be a positive whole number of PKR",
      },
      immutable: true,
    },
    admin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    festivalAt: { type: Date, required: true, immutable: true },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 128,
      immutable: true,
    },
  },
  { timestamps: true, strict: "throw" },
);

refundInstallmentSchema.pre("validate", function normalizeAndValidateTransactionId() {
  if (this.isNew || this.isModified("transactionId")) {
    this.normalizedTransactionId = normalizeReference(this.transactionId);
  }
  if (!this.normalizedTransactionId) {
    this.invalidate("normalizedTransactionId", "Refund transaction ID cannot be empty");
  }
});

refundInstallmentSchema.index(
  { normalizedTransactionId: 1 },
  { unique: true, name: "unique_festival_refund_transaction_id" },
);
refundInstallmentSchema.index(
  { admin: 1, idempotencyKey: 1 },
  { unique: true, name: "unique_refund_idempotency_key" },
);
refundInstallmentSchema.index({ entry: 1, festivalAt: 1 });
refundInstallmentSchema.index({ event: 1, festivalAt: -1 });

module.exports = mongoose.model("RefundInstallment", refundInstallmentSchema);
