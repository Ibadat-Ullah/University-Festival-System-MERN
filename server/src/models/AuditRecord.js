const mongoose = require("mongoose");

const auditActions = [
  "venue_created",
  "venue_updated",
  "venue_archived",
  "allocation_created",
  "allocation_moved",
  "payment_submitted",
  "payment_verified",
  "payment_rejected",
  "payment_voided",
  "refund_entitlement_changed",
  "refund_installment_paid",
  "event_cancelled",
  "attendance_opened",
  "attendance_finalized",
  "judge_assigned",
  "judge_assignment_revoked",
  "evaluation_submitted",
  "results_published",
  "appeal_decided",
  "waitlist_promoted",
  "waitlist_expired",
  "invitation_expired",
];

const auditRecordSchema = new mongoose.Schema(
  {
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Event",
      default: null,
      immutable: true,
    },
    eventCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
      immutable: true,
    },
    action: {
      type: String,
      enum: auditActions,
      required: true,
      immutable: true,
    },
    actorType: {
      type: String,
      enum: ["user", "system"],
      required: true,
      immutable: true,
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },
    festivalAt: { type: Date, required: true, immutable: true },
    relatedModel: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      immutable: true,
    },
    relatedRecord: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },
    before: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
    after: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 160,
      immutable: true,
    },
  },
  { timestamps: true, strict: "throw" },
);

auditRecordSchema.pre("validate", function validateActor() {
  if (this.actorType === "user" && !this.actor) {
    this.invalidate("actor", "User audit records require an actor");
  }
  if (this.actorType === "system" && this.actor) {
    this.invalidate("actor", "System audit records cannot reference a user");
  }
  if (this.event && !this.eventCode) {
    this.invalidate("eventCode", "Event audit records require an event code snapshot");
  }
});

auditRecordSchema.index(
  { idempotencyKey: 1 },
  { unique: true, name: "unique_audit_idempotency_key" },
);
auditRecordSchema.index({ event: 1, action: 1, festivalAt: -1 });
auditRecordSchema.index({ actor: 1, festivalAt: -1 });

module.exports = mongoose.model("AuditRecord", auditRecordSchema);
