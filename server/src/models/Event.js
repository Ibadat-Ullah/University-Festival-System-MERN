const mongoose = require("mongoose");
const { isMinuteAligned } = require("../utils/festivalTime");
const {
  isDateOnly,
  isKarachiSessionBoundary,
  isSessionOnKarachiDay,
} = require("../utils/task3ModelValidation");

const cancellationRecordSchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 500,
      immutable: true,
    },
    festivalAt: { type: Date, required: true, immutable: true },
    eventCode: { type: String, required: true, immutable: true },
    title: { type: String, required: true, immutable: true },
    idempotencyKey: {
      type: String,
      trim: true,
      minlength: 8,
      maxlength: 128,
      default: null,
      immutable: true,
    },
  },
  { _id: false },
);

const eventSchema = new mongoose.Schema(
  {
    registrationLockVersion: {
      type: Number,
      select: false,
    },
    eventCode: {
      type: String,
      required: true,
      immutable: true,
      uppercase: true,
      match: [/^[A-Z0-9]+$/, "Event code may contain only uppercase letters and digits"],
    },
    title: {
      type: String,
      required: [true, "Event title is required"],
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    description: {
      type: String,
      required: [true, "Event description is required"],
      trim: true,
      maxlength: 5000,
    },
    format: {
      type: String,
      required: [true, "Event format is required"],
      enum: ["Workshop", "Competition"],
      index: true,
    },
    startsAt: {
      type: Date,
      required: [true, "Event start date is required"],
      validate: {
        validator: isMinuteAligned,
        message: "Event start time must use one-minute precision",
      },
    },
    endsAt: {
      type: Date,
      required: [true, "Event end date is required"],
      validate: {
        validator: isMinuteAligned,
        message: "Event end time must use one-minute precision",
      },
    },
    timezone: {
      type: String,
      required: true,
      enum: ["Asia/Karachi"],
      default: "Asia/Karachi",
      immutable: true,
    },
    venue: {
      type: String,
      required: [true, "Event venue is required"],
      trim: true,
      maxlength: 200,
    },
    capacity: {
      type: Number,
      required: [true, "Event capacity is required"],
      min: [1, "Event capacity must be at least one"],
      max: [20, "Event capacity cannot exceed twenty"],
      validate: {
        validator: Number.isInteger,
        message: "Event capacity must be a whole number",
      },
    },
    feePkr: {
      type: Number,
      required: [true, "Event fee is required"],
      min: [0, "Event fee cannot be negative"],
      max: [6000, "Event fee cannot exceed PKR 6,000"],
      validate: {
        validator: Number.isInteger,
        message: "Event fee must be a whole number of PKR",
      },
    },
    programState: {
      type: String,
      enum: ["unscheduled", "scheduled"],
      default: "unscheduled",
      required: true,
      index: true,
    },
    venueRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Venue",
      default: null,
    },
    programDay: {
      type: String,
      default: null,
      validate: {
        validator: (value) => value === null || isDateOnly(value),
        message: "Program day must use a valid YYYY-MM-DD date",
      },
    },
    sessionStartsAt: {
      type: Date,
      default: null,
      validate: {
        validator: (value) => value === null || isKarachiSessionBoundary(value),
        message: "Session start must be on the hour or half-hour from 09:00 to 18:00 Asia/Karachi",
      },
    },
    sessionEndsAt: {
      type: Date,
      default: null,
      validate: {
        validator: (value) => value === null || isKarachiSessionBoundary(value),
        message: "Session end must be on the hour or half-hour from 09:00 to 18:00 Asia/Karachi",
      },
    },
    scheduleVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Schedule version must be a whole number",
      },
    },
    judgeAssignmentVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Judge assignment version must be a whole number",
      },
    },
    attendanceState: {
      type: String,
      enum: ["not_open", "open", "final"],
      default: "not_open",
      required: true,
      index: true,
    },
    attendanceOpenedAt: { type: Date, default: null },
    attendanceFinalizedAt: { type: Date, default: null },
    cancellationRecord: {
      type: cancellationRecordSchema,
      default: null,
    },
    status: {
      type: String,
      enum: ["draft", "published", "cancelled"],
      default: "draft",
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    festival: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FestivalSettings",
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);

eventSchema.pre("validate", function validateEventDates() {
  if (this.startsAt && this.endsAt && this.endsAt <= this.startsAt) {
    this.invalidate("endsAt", "Event end date must be after the start date");
  }
  const scheduleValues = [
    this.venueRef,
    this.programDay,
    this.sessionStartsAt,
    this.sessionEndsAt,
  ];
  const hasScheduleValues = scheduleValues.some(
    (value) => value !== null && value !== undefined,
  );
  if (this.programState === "scheduled" && scheduleValues.some((value) => !value)) {
    this.invalidate("programState", "Scheduled events require a venue, program day, and session times");
  }
  if (this.programState === "scheduled" && this.scheduleVersion < 1) {
    this.invalidate("scheduleVersion", "Scheduled events require a positive schedule version");
  }
  if (this.programState === "unscheduled" && hasScheduleValues) {
    this.invalidate("programState", "Unscheduled events cannot retain active session fields");
  }
  if (
    this.sessionStartsAt &&
    this.sessionEndsAt &&
    this.sessionEndsAt <= this.sessionStartsAt
  ) {
    this.invalidate("sessionEndsAt", "Session end must follow session start");
  }
  if (
    this.programState === "scheduled" &&
    this.programDay &&
    (!isSessionOnKarachiDay(this.sessionStartsAt, this.programDay) ||
      !isSessionOnKarachiDay(this.sessionEndsAt, this.programDay))
  ) {
    this.invalidate("programDay", "Session start and end must fall on the selected Karachi program day");
  }
  if (this.attendanceState === "not_open" && (this.attendanceOpenedAt || this.attendanceFinalizedAt)) {
    this.invalidate("attendanceOpenedAt", "Attendance timestamps require attendance to be open or final");
  }
  if (
    this.attendanceState !== "not_open" &&
    this.programState !== "scheduled"
  ) {
    this.invalidate("attendanceState", "Attendance requires a scheduled event");
  }
  if (this.attendanceState === "open" && (!this.attendanceOpenedAt || this.attendanceFinalizedAt)) {
    this.invalidate("attendanceOpenedAt", "Open attendance requires only an opening time");
  }
  if (this.attendanceState === "final" && (!this.attendanceOpenedAt || !this.attendanceFinalizedAt)) {
    this.invalidate("attendanceFinalizedAt", "Final attendance requires opening and finalization times");
  }
});

eventSchema.index({ festival: 1, status: 1, startsAt: 1 });
eventSchema.index({ status: 1, endsAt: 1, eventCode: -1 });
eventSchema.index({ festival: 1, programDay: 1, venueRef: 1, sessionStartsAt: 1 });
eventSchema.index({ festival: 1, programState: 1, status: 1 });
eventSchema.index({ createdBy: 1, endsAt: 1, eventCode: -1 });
eventSchema.index(
  { eventCode: 1 },
  {
    unique: true,
    partialFilterExpression: { eventCode: { $type: "string", $gt: "" } },
  },
);
eventSchema.index({
  createdBy: 1,
  format: 1,
  status: 1,
  startsAt: 1,
  endsAt: 1,
});
eventSchema.index({ title: "text", description: "text" });

module.exports = mongoose.model("Event", eventSchema);
