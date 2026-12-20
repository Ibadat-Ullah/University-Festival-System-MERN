const mongoose = require("mongoose");

const eventJudgeAssignmentSchema = new mongoose.Schema(
  {
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Event",
      required: true,
      immutable: true,
    },
    judge: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    slot: {
      type: Number,
      required: true,
      min: 1,
      max: 3,
      validate: {
        validator: Number.isInteger,
        message: "Judge assignment slot must be a whole number",
      },
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    assignedAt: { type: Date, required: true, immutable: true },
    state: {
      type: String,
      enum: ["active", "revoked"],
      default: "active",
      required: true,
      index: true,
    },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, optimisticConcurrency: true, strict: "throw" },
);

eventJudgeAssignmentSchema.pre("validate", function validateRevocation() {
  if (this.state === "revoked" && (!this.revokedAt || !this.revokedBy)) {
    this.invalidate("revokedAt", "Revoked assignments require an actor and time");
  }
  if (this.state === "active" && (this.revokedAt || this.revokedBy)) {
    this.invalidate("revokedAt", "Active assignments cannot have revocation details");
  }
});

eventJudgeAssignmentSchema.index(
  { event: 1, judge: 1 },
  {
    unique: true,
    name: "one_active_assignment_per_event_judge",
    partialFilterExpression: { state: "active" },
  },
);
eventJudgeAssignmentSchema.index(
  { event: 1, slot: 1 },
  {
    unique: true,
    name: "one_active_judge_per_event_slot",
    partialFilterExpression: { state: "active" },
  },
);
eventJudgeAssignmentSchema.index({ judge: 1, state: 1, event: 1 });

module.exports = mongoose.model("EventJudgeAssignment", eventJudgeAssignmentSchema);
