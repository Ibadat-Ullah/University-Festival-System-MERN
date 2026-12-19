const mongoose = require("mongoose");

const invitationStatuses = [
  "pending",
  "accepted",
  "declined",
  "revoked",
  "expired",
];

const teamInvitationSchema = new mongoose.Schema(
  {
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Team",
      required: true,
      immutable: true,
    },
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Event",
      required: true,
      immutable: true,
      index: true,
    },
    eventCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      immutable: true,
      match: [/^[A-Z0-9]+$/, "Event code may contain only uppercase letters and digits"],
    },
    teamName: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      minlength: 2,
      maxlength: 80,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    senderName: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      maxlength: 80,
    },
    senderEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      immutable: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid sender email address"],
    },
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
      index: true,
    },
    recipientName: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      maxlength: 80,
    },
    recipientEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      immutable: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid recipient email address"],
    },
    status: {
      type: String,
      required: true,
      enum: invitationStatuses,
      default: "pending",
    },
    resolvedAt: { type: Date, default: null },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

teamInvitationSchema.pre("validate", function validateInvitation() {
  if (String(this.sender) === String(this.recipient)) {
    this.invalidate("recipient", "A participant cannot invite themselves");
  }

  if (this.status === "pending") {
    if (this.resolvedAt || this.resolvedBy) {
      this.invalidate("resolvedAt", "Pending invitations cannot have resolution details");
    }
  } else if (!this.resolvedAt) {
    this.invalidate("resolvedAt", "Resolved invitations require a resolution time");
  }

  if (this.status === "accepted" || this.status === "declined") {
    if (String(this.resolvedBy) !== String(this.recipient)) {
      this.invalidate(
        "resolvedBy",
        "Accepted and declined invitations must be resolved by the recipient",
      );
    }
  } else if (this.status === "revoked") {
    if (!this.resolvedBy) {
      this.invalidate("resolvedBy", "Revoked invitations must record the resolving captain");
    }
  } else if (this.status === "expired" && this.resolvedBy) {
    this.invalidate("resolvedBy", "Expired invitations cannot have a resolving user");
  }

});

teamInvitationSchema.index(
  { team: 1, recipient: 1 },
  {
    name: "one_pending_invitation_per_team_recipient",
    unique: true,
    partialFilterExpression: { status: "pending" },
  },
);
teamInvitationSchema.index({ recipient: 1, status: 1, createdAt: -1 });
teamInvitationSchema.index({ sender: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model("TeamInvitation", teamInvitationSchema);
