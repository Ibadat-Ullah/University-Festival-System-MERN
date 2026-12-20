const mongoose = require("mongoose");

const venueSchema = new mongoose.Schema(
  {
    allocationLockVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      select: false,
      validate: {
        validator: Number.isInteger,
        message: "Venue allocation version must be a whole number",
      },
    },
    code: {
      type: String,
      required: [true, "Venue code is required"],
      trim: true,
      uppercase: true,
      minlength: 2,
      maxlength: 32,
      match: [/^[A-Z0-9-]+$/, "Venue code may contain letters, numbers, and hyphens"],
    },
    name: {
      type: String,
      required: [true, "Venue name is required"],
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    seatCount: {
      type: Number,
      required: [true, "Venue seat count is required"],
      min: [1, "Venue must have at least one seat"],
      validate: {
        validator: Number.isInteger,
        message: "Venue seat count must be a whole number",
      },
    },
    status: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
      required: true,
      index: true,
    },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true, optimisticConcurrency: true, strict: "throw" },
);

venueSchema.pre("validate", function validateArchive() {
  if (this.status === "archived" && !this.archivedAt) {
    this.invalidate("archivedAt", "Archived venues require an archive time");
  }
  if (this.status === "active" && this.archivedAt) {
    this.invalidate("archivedAt", "Active venues cannot have an archive time");
  }
});

venueSchema.index({ code: 1 }, { unique: true, name: "unique_venue_code" });
venueSchema.index({ status: 1, code: 1 });

module.exports = mongoose.model("Venue", venueSchema);
