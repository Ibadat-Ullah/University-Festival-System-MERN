const mongoose = require("mongoose");
const {
  isDateOnly,
  isKarachiSessionBoundary,
  isSessionOnKarachiDay,
} = require("../utils/task3ModelValidation");

const rosterSnapshotSchema = new mongoose.Schema(
  {
    participant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    isCaptain: { type: Boolean, required: true, default: false },
  },
  { _id: false },
);

const attendanceDecisionSchema = new mongoose.Schema(
  {
    participant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "present", "absent"],
      default: "pending",
      required: true,
    },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    decidedAt: { type: Date, default: null },
  },
  { _id: false },
);

const attendanceRecordSchema = new mongoose.Schema(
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
    allocation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EventSessionAllocation",
      required: true,
      immutable: true,
    },
    allocationVersion: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Allocation version must be a whole number",
      },
      immutable: true,
    },
    venueCode: { type: String, required: true, trim: true, uppercase: true, immutable: true },
    venueName: { type: String, required: true, trim: true, immutable: true },
    programDay: {
      type: String,
      required: true,
      validate: {
        validator: isDateOnly,
        message: "Program day must use a valid YYYY-MM-DD date",
      },
      immutable: true,
    },
    sessionStartsAt: {
      type: Date,
      required: true,
      validate: {
        validator: isKarachiSessionBoundary,
        message: "Session start must be on a valid Karachi half-hour boundary",
      },
      immutable: true,
    },
    sessionEndsAt: {
      type: Date,
      required: true,
      validate: {
        validator: isKarachiSessionBoundary,
        message: "Session end must be on a valid Karachi half-hour boundary",
      },
      immutable: true,
    },
    rosterSnapshot: {
      type: [rosterSnapshotSchema],
      required: true,
      immutable: true,
    },
    decisions: { type: [attendanceDecisionSchema], required: true, default: undefined },
    state: {
      type: String,
      enum: ["open", "final"],
      default: "open",
      required: true,
      index: true,
    },
    openedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    openedAt: { type: Date, required: true, immutable: true },
    finalizedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    finalizedAt: { type: Date, default: null },
  },
  { timestamps: true, optimisticConcurrency: true, strict: "throw" },
);

attendanceRecordSchema.pre("validate", function validateAttendance() {
  if (
    this.programDay &&
    (!isSessionOnKarachiDay(this.sessionStartsAt, this.programDay) ||
      !isSessionOnKarachiDay(this.sessionEndsAt, this.programDay))
  ) {
    this.invalidate("programDay", "Attendance session must fall on its snapshotted Karachi day");
  }
  if (this.sessionStartsAt && this.sessionEndsAt && this.sessionEndsAt <= this.sessionStartsAt) {
    this.invalidate("sessionEndsAt", "Attendance session end must follow its start");
  }
  const rosterIds = (this.rosterSnapshot || []).map(({ participant }) =>
    String(participant),
  );
  const decisionIds = (this.decisions || []).map(({ participant }) =>
    String(participant),
  );
  if (!rosterIds.length || new Set(rosterIds).size !== rosterIds.length) {
    this.invalidate("rosterSnapshot", "Attendance roster must contain unique members");
  }
  if (
    rosterIds.length !== decisionIds.length ||
    rosterIds.some((participantId) => !decisionIds.includes(participantId))
  ) {
    this.invalidate("decisions", "Every snapshotted member requires exactly one attendance decision");
  }
  for (const decision of this.decisions || []) {
    if (decision.status === "pending" && (decision.decidedBy || decision.decidedAt)) {
      this.invalidate("decisions", "Pending attendance decisions cannot have decision metadata");
    }
    if (
      decision.status !== "pending" &&
      (!decision.decidedBy || !decision.decidedAt)
    ) {
      this.invalidate("decisions", "Present or absent decisions require an actor and time");
    }
  }
  if (this.state === "final") {
    if (!this.finalizedBy || !this.finalizedAt) {
      this.invalidate("finalizedAt", "Final attendance requires a finalizing actor and time");
    }
    if ((this.decisions || []).some(({ status }) => status === "pending")) {
      this.invalidate("decisions", "Attendance cannot be finalized with pending decisions");
    }
  } else if (this.finalizedBy || this.finalizedAt) {
    this.invalidate("finalizedAt", "Open attendance cannot have finalization metadata");
  }
});

attendanceRecordSchema.index(
  { entry: 1 },
  { unique: true, name: "one_attendance_record_per_entry" },
);
attendanceRecordSchema.index({ event: 1, state: 1 });
attendanceRecordSchema.index({ "decisions.participant": 1, event: 1 });

module.exports = mongoose.model("AttendanceRecord", attendanceRecordSchema);
