const mongoose = require("mongoose");
const {
  FESTIVAL_TIMEZONE,
  addDays,
  isMinuteAligned,
  isValidDateOnly,
} = require("../utils/festivalTime");

const festivalSettingsSchema = new mongoose.Schema(
  {
    registrationLockVersion: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
      validate: {
        validator: Number.isInteger,
        message: "Registration lock version must be a whole number",
      },
    },
    key: {
      type: String,
      required: true,
      default: "default",
      enum: ["default"],
      unique: true,
    },
    festivalName: {
      type: String,
      required: [true, "Festival name is required"],
      trim: true,
      minlength: 2,
      maxlength: 120,
      default: "Festival Platform",
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    timezone: {
      type: String,
      required: true,
      enum: [FESTIVAL_TIMEZONE],
      default: FESTIVAL_TIMEZONE,
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: [/^[A-Z]{3}$/, "Currency must be a three-letter ISO code"],
      default: "PKR",
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    festivalStartDate: {
      type: String,
      default: null,
      validate: {
        validator: (value) => value === null || isValidDateOnly(value),
        message: "Festival start date must use YYYY-MM-DD format",
      },
    },
    festivalEndDate: {
      type: String,
      default: null,
      validate: {
        validator: (value) => value === null || isValidDateOnly(value),
        message: "Festival end date must use YYYY-MM-DD format",
      },
    },
    festivalClock: {
      type: Date,
      default: null,
      validate: {
        validator: (value) => value === null || isMinuteAligned(value),
        message: "Festival clock must have one-minute precision",
      },
    },
    datesLockedAt: {
      type: Date,
      default: null,
    },
    adminBootstrapUsed: {
      type: Boolean,
      default: false,
      select: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, result) {
        delete result.key;
        delete result.adminBootstrapUsed;
        delete result.__v;
        result.datesLocked = Boolean(result.datesLockedAt);
        return result;
      },
    },
  },
);

festivalSettingsSchema.pre("validate", function validateFestivalDates() {
  const { festivalStartDate, festivalEndDate, festivalClock } = this;
  if (Boolean(festivalStartDate) !== Boolean(festivalEndDate)) {
    this.invalidate(
      "festivalEndDate",
      "Festival start and end dates must be configured together",
    );
    return;
  }
  if (!festivalStartDate) {
    if (festivalClock) {
      this.invalidate("festivalClock", "Configure festival dates before setting the clock");
    }
    return;
  }
  if (festivalEndDate !== addDays(festivalStartDate, 2)) {
    this.invalidate("festivalEndDate", "Festival must run for three consecutive days");
    return;
  }

});

module.exports = mongoose.model("FestivalSettings", festivalSettingsSchema);
