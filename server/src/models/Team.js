const mongoose = require("mongoose");

const teamMemberSchema = new mongoose.Schema(
  {
    participant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address"],
    },
    university: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "",
    },
    academicDivision: {
      type: String,
      required: true,
      enum: ["A", "B", "C"],
    },
    joinedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const teamSchema = new mongoose.Schema(
  {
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
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    captain: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    members: {
      type: [teamMemberSchema],
      required: true,
      default: undefined,
    },
    rosterLocked: { type: Boolean, required: true, default: false },
    lockedByEntry: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EventEntry",
      default: null,
    },
    activeMemberIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: undefined,
      select: false,
    },
  },
  { timestamps: true, optimisticConcurrency: true },
);

teamSchema.pre("validate", function validateTeam() {
  const memberIds = (this.members || []).map(({ participant }) =>
    String(participant),
  );

  if (memberIds.length < 1 || memberIds.length > 4) {
    this.invalidate("members", "A competition team must contain one to four accepted members");
  }
  if (new Set(memberIds).size !== memberIds.length) {
    this.invalidate("members", "A team cannot contain the same participant twice");
  }
  if (!memberIds.includes(String(this.captain))) {
    this.invalidate("captain", "The team captain must be an accepted team member");
  }
  if (this.rosterLocked && !this.lockedByEntry) {
    this.invalidate("lockedByEntry", "A locked team must identify the entry holding its roster");
  }
  if (!this.rosterLocked && this.lockedByEntry) {
    this.invalidate("lockedByEntry", "An unlocked team cannot reference a locking entry");
  }
  if (
    !this.isNew &&
    this.rosterLocked &&
    (this.isModified("members") || this.isModified("captain"))
  ) {
    this.invalidate("members", "A locked team roster and captain cannot be changed");
  }

  this.activeMemberIds = this.members?.map(({ participant }) => participant);
});

teamSchema.index(
  { event: 1, activeMemberIds: 1 },
  {
    name: "unique_competition_team_membership",
    unique: true,
    partialFilterExpression: { activeMemberIds: { $exists: true } },
  },
);
teamSchema.index({ event: 1, updatedAt: -1 });

module.exports = mongoose.model("Team", teamSchema);
