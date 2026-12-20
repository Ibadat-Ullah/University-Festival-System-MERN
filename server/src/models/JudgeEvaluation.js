const mongoose = require("mongoose");

function isOptionalIntegerScore(value) {
  return value === undefined || value === null || Number.isInteger(value);
}

const draftScoreSchema = new mongoose.Schema(
  {
    design: {
      type: Number,
      min: 0,
      max: 100,
      validate: {
        validator: isOptionalIntegerScore,
        message: "Design draft score must be a whole number",
      },
    },
    execution: {
      type: Number,
      min: 0,
      max: 100,
      validate: {
        validator: isOptionalIntegerScore,
        message: "Execution draft score must be a whole number",
      },
    },
    impact: {
      type: Number,
      min: 0,
      max: 100,
      validate: {
        validator: isOptionalIntegerScore,
        message: "Impact draft score must be a whole number",
      },
    },
  },
  { _id: false },
);

const judgeEvaluationSchema = new mongoose.Schema(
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
    assignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EventJudgeAssignment",
      required: true,
      immutable: true,
    },
    judge: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    draftScores: { type: draftScoreSchema, default: () => ({}) },
    draftUpdatedAt: { type: Date, default: null },
    latestSubmissionVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Submission version must be a whole number",
      },
    },
    state: {
      type: String,
      enum: ["draft", "submitted"],
      default: "draft",
      required: true,
      index: true,
    },
  },
  { timestamps: true, optimisticConcurrency: true, strict: "throw" },
);

judgeEvaluationSchema.pre("validate", function validateEvaluation() {
  if (this.latestSubmissionVersion === 0 && this.state !== "draft") {
    this.invalidate("state", "An evaluation without a submission must remain a draft");
  }
  if (this.latestSubmissionVersion > 0 && this.state !== "submitted") {
    this.invalidate("state", "An evaluation with a submission must be marked submitted");
  }
  for (const [criterion, score] of Object.entries(this.draftScores?.toObject?.() || {})) {
    if (score !== undefined && score !== null && !Number.isInteger(score)) {
      this.invalidate(`draftScores.${criterion}`, "Draft scores must be whole numbers");
    }
  }
});

judgeEvaluationSchema.index(
  { event: 1, entry: 1, judge: 1 },
  { unique: true, name: "one_judge_evaluation_per_entry" },
);
judgeEvaluationSchema.index({ judge: 1, event: 1, state: 1 });

module.exports = mongoose.model("JudgeEvaluation", judgeEvaluationSchema);
