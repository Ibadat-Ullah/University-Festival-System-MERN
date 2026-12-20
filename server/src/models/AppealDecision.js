const mongoose = require("mongoose");

function isCriterionAverage(value) {
  const average = Number(value?.toString?.());
  return Number.isFinite(average) && average >= 0 && average <= 100;
}

const appealDecisionSchema = new mongoose.Schema(
  {
    appeal: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Appeal",
      required: true,
      immutable: true,
    },
    decisionVersion: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Appeal decision version must be a whole number",
      },
      immutable: true,
    },
    reviewedPublication: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ResultPublication",
      required: true,
      immutable: true,
    },
    reviewedPublicationVersion: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Reviewed publication version must be a whole number",
      },
      immutable: true,
    },
    decision: {
      type: String,
      enum: ["accepted", "rejected"],
      required: true,
      immutable: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 2000,
      immutable: true,
    },
    challengedAverage: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
      validate: {
        validator: isCriterionAverage,
        message: "Challenged criterion average must be between 0 and 100",
      },
      immutable: true,
    },
    certifiedScore: {
      type: Number,
      min: 0,
      max: 100,
      default: null,
      validate: {
        validator(value) {
          return value === null || Number.isInteger(value);
        },
        message: "Certified score must be a whole number",
      },
      immutable: true,
    },
    decidedBy: {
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

appealDecisionSchema.pre("validate", function validateAppealDecision() {
  if (this.decision === "accepted") {
    if (!Number.isInteger(this.certifiedScore)) {
      this.invalidate("certifiedScore", "Accepted appeals require a certified whole score");
    } else if (
      this.challengedAverage &&
      Number(this.challengedAverage.toString()) === this.certifiedScore
    ) {
      this.invalidate("certifiedScore", "Certified score must differ from the challenged average");
    }
  } else if (this.certifiedScore !== null && this.certifiedScore !== undefined) {
    this.invalidate("certifiedScore", "Rejected appeals cannot replace a score");
  }
});

appealDecisionSchema.index(
  { appeal: 1, decisionVersion: 1 },
  { unique: true, name: "unique_appeal_decision_version" },
);
appealDecisionSchema.index(
  { decidedBy: 1, idempotencyKey: 1 },
  { unique: true, name: "unique_appeal_decision_idempotency_key" },
);
appealDecisionSchema.index({ reviewedPublication: 1, festivalAt: -1 });

module.exports = mongoose.model("AppealDecision", appealDecisionSchema);
