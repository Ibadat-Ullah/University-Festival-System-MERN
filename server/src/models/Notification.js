const mongoose = require("mongoose");

const notificationActions = [
  "entry_confirmed",
  "entry_waitlisted",
  "entry_promoted",
  "entry_withdrawn",
  "waitlist_expired",
  "invitation_received",
  "invitation_accepted",
  "invitation_declined",
  "invitation_revoked",
  "invitation_expired",
  "event_allocated",
  "event_rescheduled",
  "payment_submitted",
  "payment_verified",
  "payment_rejected",
  "refund_entitlement_changed",
  "refund_installment_paid",
  "event_cancelled",
  "attendance_opened",
  "attendance_finalized",
  "results_published",
  "appeal_decided",
];

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Event",
      required: true,
      immutable: true,
    },
    eventCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      immutable: true,
      match: [/^[A-Z0-9]+$/, "Event code may contain only uppercase letters and digits"],
    },
    action: {
      type: String,
      required: true,
      enum: notificationActions,
      immutable: true,
    },
    entry: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EventEntry",
      default: null,
      immutable: true,
    },
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Team",
      default: null,
      immutable: true,
    },
    teamName: {
      type: String,
      trim: true,
      maxlength: 80,
      immutable: true,
    },
    invitation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TeamInvitation",
      default: null,
      immutable: true,
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },
    reason: { type: String, trim: true, maxlength: 500, immutable: true },
    dedupeKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
      immutable: true,
    },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

notificationSchema.pre("validate", function validateNotification() {
  if (!this.entry && !this.team && !this.invitation) {
    this.invalidate(
      "entry",
      "A notification must identify an entry, team, or invitation",
    );
  }
  if (this.team && !this.teamName) {
    this.invalidate("teamName", "Team notifications must preserve the team name");
  }
  if (this.readAt && this.createdAt && this.readAt < this.createdAt) {
    this.invalidate("readAt", "A notification cannot be read before it was created");
  }
});

notificationSchema.index(
  { dedupeKey: 1 },
  { name: "unique_notification_transition", unique: true },
);
notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, readAt: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
