const mongoose = require("mongoose");
const { normalizeReference } = require("../utils/task3ModelValidation");

const paymentSubmissionSchema = new mongoose.Schema(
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
    payer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    reference: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      immutable: true,
    },
    normalizedReference: {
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
        message: "Payment amount must be a positive whole number of PKR",
      },
      immutable: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 128,
      immutable: true,
    },
    status: {
      type: String,
      enum: ["pending", "verified", "rejected", "voided"],
      default: "pending",
      required: true,
      index: true,
    },
    submittedAt: { type: Date, required: true, immutable: true },
  },
  { timestamps: true, strict: "throw" },
);

paymentSubmissionSchema.pre("validate", function normalizeAndValidateReference() {
  if (this.isNew || this.isModified("reference")) {
    this.normalizedReference = normalizeReference(this.reference);
  }
  if (!this.normalizedReference) {
    this.invalidate("normalizedReference", "Payment reference cannot be empty");
  }
});

paymentSubmissionSchema.index(
  { normalizedReference: 1 },
  { unique: true, name: "unique_festival_payment_reference" },
);
paymentSubmissionSchema.index(
  { entry: 1 },
  {
    unique: true,
    name: "one_pending_payment_per_entry",
    partialFilterExpression: { status: "pending" },
  },
);
paymentSubmissionSchema.index(
  { payer: 1, idempotencyKey: 1 },
  { unique: true, name: "unique_payment_idempotency_key" },
);
paymentSubmissionSchema.index({ status: 1, submittedAt: 1 });

module.exports = mongoose.model("PaymentSubmission", paymentSubmissionSchema);
