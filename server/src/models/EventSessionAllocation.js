const mongoose = require("mongoose");
const {
  isDateOnly,
  isIntegerInRange,
  isKarachiSessionBoundary,
  isSessionOnKarachiDay,
} = require("../utils/task3ModelValidation");

const eventSessionAllocationSchema = new mongoose.Schema(
  {
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Event",
      required: true,
      immutable: true,
    },
    eventCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      immutable: true,
      match: [/^[A-Z0-9]+$/, "Event code may contain only uppercase letters and digits"],
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Allocation version must be a whole number",
      },
      immutable: true,
    },
    venue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Venue",
      required: true,
      immutable: true,
    },
    venueCode: { type: String, required: true, trim: true, uppercase: true, immutable: true },
    venueName: { type: String, required: true, trim: true, immutable: true },
    venueSeatCountSnapshot: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Venue seat snapshot must be a whole number",
      },
      immutable: true,
    },
    eventFormat: {
      type: String,
      enum: ["Workshop", "Competition"],
      required: true,
      immutable: true,
    },
    eventCapacitySnapshot: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Event capacity snapshot must be a whole number",
      },
      immutable: true,
    },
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
        message: "Session start must be on the hour or half-hour from 09:00 to 18:00 Asia/Karachi",
      },
      immutable: true,
    },
    sessionEndsAt: {
      type: Date,
      required: true,
      validate: {
        validator: isKarachiSessionBoundary,
        message: "Session end must be on the hour or half-hour from 09:00 to 18:00 Asia/Karachi",
      },
      immutable: true,
    },
    timezone: {
      type: String,
      enum: ["Asia/Karachi"],
      default: "Asia/Karachi",
      required: true,
      immutable: true,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    festivalAt: { type: Date, required: true, immutable: true },
    previousVersion: { type: Number, min: 1, default: null, immutable: true },
  },
  { timestamps: true, strict: "throw" },
);

eventSessionAllocationSchema.pre("validate", function validateSession() {
  if (
    this.sessionStartsAt &&
    this.sessionEndsAt &&
    this.sessionEndsAt <= this.sessionStartsAt
  ) {
    this.invalidate("sessionEndsAt", "Session end must follow session start");
  }
  if (
    this.programDay &&
    ((!isSessionOnKarachiDay(this.sessionStartsAt, this.programDay)) ||
      (!isSessionOnKarachiDay(this.sessionEndsAt, this.programDay)))
  ) {
    this.invalidate("programDay", "Session start and end must fall on the selected Karachi program day");
  }
  if (!isIntegerInRange(this.eventCapacitySnapshot, 1, 20)) {
    this.invalidate("eventCapacitySnapshot", "Event capacity snapshot must be between 1 and 20");
  }
  const requiredSeats =
    this.eventFormat === "Competition"
      ? this.eventCapacitySnapshot * 4
      : this.eventCapacitySnapshot;
  if (
    Number.isInteger(this.venueSeatCountSnapshot) &&
    this.venueSeatCountSnapshot < requiredSeats
  ) {
    this.invalidate("venueSeatCountSnapshot", "Venue snapshot does not have enough seats for this event");
  }
  if (
    this.version === 1 &&
    this.previousVersion !== null &&
    this.previousVersion !== undefined
  ) {
    this.invalidate("previousVersion", "The first allocation cannot have a previous version");
  }
  if (
    Number.isInteger(this.version) &&
    this.version > 1 &&
    this.previousVersion !== this.version - 1
  ) {
    this.invalidate("previousVersion", "Allocation versions must be consecutive");
  }
});

eventSessionAllocationSchema.index(
  { event: 1, version: 1 },
  { unique: true, name: "unique_event_allocation_version" },
);
eventSessionAllocationSchema.index({ venue: 1, programDay: 1, sessionStartsAt: 1 });
eventSessionAllocationSchema.index({ event: 1, festivalAt: -1 });

module.exports = mongoose.model("EventSessionAllocation", eventSessionAllocationSchema);
