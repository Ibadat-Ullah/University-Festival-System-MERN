const mongoose = require("mongoose");

function isWholeScore(value) {
  return Number.isInteger(value);
}

const evaluationSubmissionSchema = new mongoose.Schema(
  {
    evaluation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "JudgeEvaluation",
      required: true,
      immutable: true,
    },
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
    judge: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Evaluation version must be a whole number",
      },
      immutable: true,
    },
    design: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
      validate: { validator: isWholeScore, message: "Design score must be a whole number" },
      immutable: true,
    },
    execution: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
      validate: { validator: isWholeScore, message: "Execution score must be a whole number" },
      immutable: true,
    },
    impact: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
      validate: { validator: isWholeScore, message: "Impact score must be a whole number" },
      immutable: true,
    },
    submittedAt: { type: Date, required: true, immutable: true },
  },
  { timestamps: true, strict: "throw" },
);

evaluationSubmissionSchema.index(
  { evaluation: 1, version: 1 },
  { unique: true, name: "unique_evaluation_submission_version" },
);
evaluationSubmissionSchema.index({ event: 1, entry: 1, judge: 1, version: -1 });
evaluationSubmissionSchema.index({ judge: 1, submittedAt: -1 });

module.exports = mongoose.model("EvaluationSubmission", evaluationSubmissionSchema);
