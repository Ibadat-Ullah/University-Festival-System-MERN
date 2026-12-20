const mongoose = require("mongoose");

function isCriterionAverage(value) {
  const average = Number(value?.toString?.());
  return Number.isFinite(average) && average >= 0 && average <= 100;
}

const appealSchema = new mongoose.Schema(
  {
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Event",
      required: true,
      immutable: true,
    },
    entry: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EventEntry",
      required: true,
      immutable: true,
    },
    captain: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    criterion: {
      type: String,
      enum: ["Design", "Execution", "Impact"],
      required: true,
      immutable: true,
    },
    grounds: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 2000,
      immutable: true,
    },
    challengedPublication: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ResultPublication",
      required: true,
      immutable: true,
    },
    challengedVersion: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Challenged publication version must be a whole number",
      },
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
    firstPublishedAt: { type: Date, required: true, immutable: true },
    submittedAt: { type: Date, required: true, immutable: true },
    status: {
      type: String,
      enum: ["submitted", "needs_review", "accepted", "rejected"],
      default: "submitted",
      required: true,
      index: true,
    },
  },
  { timestamps: true, optimisticConcurrency: true, strict: "throw" },
);

appealSchema.index(
  { event: 1, entry: 1 },
  { unique: true, name: "one_criterion_appeal_per_competition_entry" },
);
appealSchema.index({ event: 1, status: 1, submittedAt: 1 });
appealSchema.index({ captain: 1, submittedAt: -1 });

module.exports = mongoose.model("Appeal", appealSchema);
