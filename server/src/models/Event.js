const mongoose = require("mongoose");
const { isMinuteAligned } = require("../utils/festivalTime");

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
});

eventSchema.index({ festival: 1, status: 1, startsAt: 1 });
eventSchema.index({ status: 1, endsAt: 1, eventCode: -1 });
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
