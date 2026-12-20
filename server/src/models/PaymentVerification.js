const mongoose = require("mongoose");

const paymentVerificationSchema = new mongoose.Schema(
  {
    paymentSubmission: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentSubmission",
      required: true,
      immutable: true,
    },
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
    amountPkr: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Payment decision amount must be a positive whole number of PKR",
      },
      immutable: true,
    },
    decision: {
      type: String,
      enum: ["verified", "rejected", "voided"],
      required: true,
      immutable: true,
    },
    actorType: {
      type: String,
      enum: ["user", "system"],
      required: true,
      immutable: true,
    },
    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },
    reason: { type: String, trim: true, maxlength: 500, default: null, immutable: true },
    submissionStatusAtDecision: {
      type: String,
      enum: ["pending"],
      required: true,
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
    festivalAt: { type: Date, required: true, immutable: true },
  },
  { timestamps: true, strict: "throw" },
);

paymentVerificationSchema.pre("validate", function validateDecision() {
  if (this.actorType === "user" && !this.decidedBy) {
    this.invalidate("decidedBy", "User decisions require an actor");
  }
  if (this.actorType === "system" && this.decidedBy) {
    this.invalidate("decidedBy", "System decisions cannot reference a user actor");
  }
  if (
    (this.decision === "rejected" || this.decision === "voided") &&
    !this.reason?.trim()
  ) {
    this.invalidate("reason", "Rejected or voided payments require a reason");
  }
  if (this.decision === "verified" && this.reason) {
    this.invalidate("reason", "Verified payments do not have a rejection reason");
  }
});

paymentVerificationSchema.index(
  { paymentSubmission: 1 },
  { unique: true, name: "one_payment_decision_per_submission" },
);
paymentVerificationSchema.index({ event: 1, decision: 1, festivalAt: -1 });
paymentVerificationSchema.index(
  { actorType: 1, decidedBy: 1, idempotencyKey: 1 },
  { unique: true, name: "unique_payment_decision_idempotency_key" },
);

module.exports = mongoose.model("PaymentVerification", paymentVerificationSchema);
