const mongoose = require("mongoose");

const refundEntitlementSchema = new mongoose.Schema(
  {
    entry: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EventEntry",
      required: true,
      immutable: true,
    },
    invoice: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Invoice",
      required: true,
      immutable: true,
    },
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Event",
      required: true,
      immutable: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Refund entitlement version must be a whole number",
      },
      immutable: true,
    },
    source: {
      type: String,
      enum: ["voluntary_withdrawal", "organizer_withdrawal", "event_cancellation"],
      required: true,
      immutable: true,
    },
    verifiedAmountSnapshotPkr: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Verified payment snapshot must be whole PKR",
      },
      immutable: true,
    },
    percent: { type: Number, enum: [70, 100], required: true, immutable: true },
    entitlementPkr: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Refund entitlement must be whole PKR",
      },
      immutable: true,
    },
    refundedBeforePkr: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Previously refunded amount must be whole PKR",
      },
      immutable: true,
    },
    supersedes: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RefundEntitlement",
      default: null,
      immutable: true,
    },
    state: {
      type: String,
      enum: ["current", "superseded"],
      default: "current",
      required: true,
      index: true,
    },
    actorType: { type: String, enum: ["user", "system"], required: true, immutable: true },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },
    festivalAt: { type: Date, required: true, immutable: true },
  },
  { timestamps: true, strict: "throw" },
);

refundEntitlementSchema.pre("validate", function validateEntitlement() {
  const expectedPercent = this.source === "voluntary_withdrawal" ? 70 : 100;
  if (this.percent !== expectedPercent) {
    this.invalidate("percent", "Refund percentage does not match the entitlement source");
  }
  if (this.actorType === "user" && !this.actor) {
    this.invalidate("actor", "User-issued entitlements require an actor");
  }
  if (this.actorType === "system" && this.actor) {
    this.invalidate("actor", "System-issued entitlements cannot reference a user");
  }
  if (
    Number.isInteger(this.verifiedAmountSnapshotPkr) &&
    Number.isInteger(this.percent)
  ) {
    const expectedAmount = Math.floor(
      (this.verifiedAmountSnapshotPkr * this.percent) / 100 + 0.5,
    );
    if (this.entitlementPkr !== expectedAmount) {
      this.invalidate("entitlementPkr", "Entitlement does not match verified payments and policy");
    }
  }
  if (this.refundedBeforePkr > this.entitlementPkr) {
    this.invalidate("refundedBeforePkr", "Previously refunded amount exceeds the entitlement");
  }
  if (this.version === 1 && this.supersedes) {
    this.invalidate("supersedes", "The first entitlement cannot supersede another record");
  }
  if (this.version > 1 && !this.supersedes) {
    this.invalidate("supersedes", "Replacement entitlements must reference the prior version");
  }
});

refundEntitlementSchema.index(
  { entry: 1, version: 1 },
  { unique: true, name: "unique_refund_entitlement_version" },
);
refundEntitlementSchema.index(
  { entry: 1 },
  {
    unique: true,
    name: "one_current_refund_entitlement_per_entry",
    partialFilterExpression: { state: "current" },
  },
);
refundEntitlementSchema.index({ event: 1, state: 1 });

module.exports = mongoose.model("RefundEntitlement", refundEntitlementSchema);
