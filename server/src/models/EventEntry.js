const mongoose = require("mongoose");
const ApiError = require("../utils/ApiError");

const memberSnapshotSchema = new mongoose.Schema(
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
  },
  { _id: false },
);

const captainSnapshotSchema = new mongoose.Schema(
  {
    participant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address"],
    },
    university: { type: String, trim: true, maxlength: 160, default: "" },
    academicDivision: {
      type: String,
      required: true,
      enum: ["A", "B", "C"],
    },
  },
  { _id: false },
);

const withdrawalSchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const eventEntrySchema = new mongoose.Schema(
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
    eventFormat: {
      type: String,
      required: true,
      enum: ["Workshop", "Competition"],
      immutable: true,
    },
    entrantType: {
      type: String,
      required: true,
      enum: ["individual", "team"],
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
    captain: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },
    captainSnapshot: {
      type: captainSnapshotSchema,
      default: null,
      immutable: true,
    },
    roster: {
      type: [memberSnapshotSchema],
      required: true,
      default: undefined,
      immutable: true,
    },
    priorityDivision: {
      type: String,
      required: true,
      enum: ["A", "B", "C"],
      immutable: true,
    },
    submittedAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
    status: {
      type: String,
      required: true,
      enum: ["confirmed", "waitlisted", "withdrawn", "expired"],
      index: true,
    },
    confirmedAt: { type: Date, default: null },
    withdrawal: { type: withdrawalSchema, default: null },
    expiredAt: { type: Date, default: null },
    activeParticipantIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: undefined,
      select: false,
    },
    activeTeam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Team",
      default: undefined,
      select: false,
    },
  },
  { timestamps: true, optimisticConcurrency: true },
);

eventEntrySchema.pre("validate", function validateEntry() {
  const isActive = this.status === "confirmed" || this.status === "waitlisted";
  const participantIds = (this.roster || []).map(({ participant }) =>
    String(participant),
  );
  const uniqueParticipantIds = new Set(participantIds);

  if (participantIds.length !== uniqueParticipantIds.size) {
    this.invalidate("roster", "An entry cannot contain the same participant twice");
  }

  const isIndividualWorkshop =
    this.eventFormat === "Workshop" && this.entrantType === "individual";
  const isCompetitionTeam =
    this.eventFormat === "Competition" && this.entrantType === "team";

  if (!isIndividualWorkshop && !isCompetitionTeam) {
    this.invalidate(
      "entrantType",
      "Workshops require individual entries and competitions require team entries",
    );
  }

  if (isIndividualWorkshop) {
    if (participantIds.length !== 1) {
      this.invalidate("roster", "A workshop entry must contain exactly one participant");
    }
    if (this.team || this.captain || this.captainSnapshot) {
      this.invalidate(
        "team",
        "Individual workshop entries cannot reference a team or captain",
      );
    }
    if (
      this.roster?.[0] &&
      this.priorityDivision !== this.roster[0].academicDivision
    ) {
      this.invalidate(
        "priorityDivision",
        "An individual entry must use the entrant's academic division",
      );
    }
  }

  if (isCompetitionTeam) {
    if (participantIds.length < 2 || participantIds.length > 4) {
      this.invalidate("roster", "A competition entry must contain two to four members");
    }
    if (!this.team) {
      this.invalidate("team", "A competition entry must reference its team");
    }
    if (!this.captain || !this.captainSnapshot) {
      this.invalidate("captain", "A competition entry must preserve its captain");
    } else {
      if (String(this.captainSnapshot.participant) !== String(this.captain)) {
        this.invalidate(
          "captainSnapshot",
          "Captain snapshot must identify the recorded captain",
        );
      }
      if (!participantIds.includes(String(this.captain))) {
        this.invalidate("captain", "The recorded captain must be in the submitted roster");
      }
      if (this.priorityDivision !== this.captainSnapshot.academicDivision) {
        this.invalidate(
          "priorityDivision",
          "A team entry must use its recorded captain's academic division",
        );
      }
    }
  }

  if (this.status === "confirmed" && !this.confirmedAt) {
    this.invalidate("confirmedAt", "Confirmed entries require a confirmation time");
  }
  if (this.status === "waitlisted" && this.confirmedAt) {
    this.invalidate("confirmedAt", "Waitlisted entries cannot have a confirmation time");
  }
  if (this.status === "withdrawn" && !this.withdrawal) {
    this.invalidate("withdrawal", "Withdrawn entries require withdrawal details");
  }
  if (this.status !== "withdrawn" && this.withdrawal) {
    this.invalidate("withdrawal", "Only withdrawn entries can have withdrawal details");
  }
  if (this.status === "expired" && !this.expiredAt) {
    this.invalidate("expiredAt", "Expired entries require an expiry time");
  }
  if (this.status !== "expired" && this.expiredAt) {
    this.invalidate("expiredAt", "Only expired entries can have an expiry time");
  }
  if (this.status === "expired" && this.confirmedAt) {
    this.invalidate("confirmedAt", "Confirmed entries cannot expire from the waitlist");
  }

  if (isActive) {
    this.activeParticipantIds = (this.roster || []).map(
      ({ participant }) => participant,
    );
    this.activeTeam = this.entrantType === "team" ? this.team : undefined;
  } else {
    this.activeParticipantIds = undefined;
    this.activeTeam = undefined;
  }

});

eventEntrySchema.statics.syncTeamLock = async function syncTeamLock(entry, session) {
  if (entry.isNew) {
    if (!entry.team) return null;
  } else if (!entry.isModified("status")) {
    return null;
  }

  if (entry.team && !session?.inTransaction?.()) {
    throw new ApiError(
      409,
      "Competition entry changes must run in a database transaction",
    );
  }

  const previousEntry = entry.isNew
    ? null
    : await this.findById(entry._id).session(session);
  if (!entry.isNew && !previousEntry) return null;

  const freesConfirmedPlace =
    previousEntry?.status === "confirmed" && entry.status !== "confirmed";
  if (freesConfirmedPlace && !session?.inTransaction?.()) {
    throw new ApiError(
      409,
      "A confirmed entry must be withdrawn inside a database transaction",
    );
  }

  if (!entry.team) return previousEntry;
  if (!session?.inTransaction?.()) {
    throw new ApiError(
      409,
      "Competition entry changes must run in a database transaction",
    );
  }

  const isActive = ["confirmed", "waitlisted"].includes(entry.status);
  const Team = require("./Team");
  if (isActive) {
    const team = await Team.findOne({
      _id: entry.team,
      event: entry.event,
    }).session(session);
    if (!team) {
      throw new ApiError(409, "The submitted competition team was not found");
    }

    const entryMembers = new Set(
      (entry.roster || []).map(({ participant }) => String(participant)),
    );
    const teamMembers = new Set(
      (team.members || []).map(({ participant }) => String(participant)),
    );
    const sameRoster =
      entryMembers.size === teamMembers.size &&
      [...entryMembers].every((participant) => teamMembers.has(participant));
    if (!sameRoster || String(team.captain) !== String(entry.captain)) {
      throw new ApiError(409, "The team roster or captain changed before entry submission");
    }
    if (team.rosterLocked && String(team.lockedByEntry) !== String(entry._id)) {
      throw new ApiError(409, "The team is already locked by another active entry");
    }

    team.rosterLocked = true;
    team.lockedByEntry = entry._id;
    await team.save({ session });
    return previousEntry;
  }

  if (!previousEntry || !["confirmed", "waitlisted"].includes(previousEntry.status)) {
    return previousEntry;
  }

  const team = await Team.findOne({
    _id: entry.team,
    event: entry.event,
    lockedByEntry: entry._id,
  }).session(session);
  if (!team) {
    throw new ApiError(409, "The active entry does not hold its team's roster lock");
  }
  team.rosterLocked = false;
  team.lockedByEntry = null;
  await team.save({ session });
  return previousEntry;
};

eventEntrySchema.pre("save", async function syncTeamLock() {
  const previousEntry = await this.constructor.syncTeamLock(
    this,
    this.$session(),
  );
  this.$locals.previousStatus = previousEntry?.status;
});

eventEntrySchema.post("save", async function settleReleasedPlace() {
  const activeStatuses = ["confirmed", "waitlisted"];
  if (
    !activeStatuses.includes(this.$locals.previousStatus) ||
    activeStatuses.includes(this.status)
  ) {
    return;
  }
  const session = this.$session();
  if (!session?.inTransaction?.()) {
    throw new ApiError(
      409,
      "A released event place must be settled inside a database transaction",
    );
  }
  const waitlistService = require("../services/waitlistService");
  await waitlistService.settleWaitlistsInSession(session);
});

eventEntrySchema.index(
  { event: 1, activeParticipantIds: 1 },
  {
    name: "unique_active_event_participant",
    unique: true,
    partialFilterExpression: { activeParticipantIds: { $exists: true } },
  },
);
eventEntrySchema.index(
  { event: 1, activeTeam: 1 },
  {
    name: "unique_active_team_entry",
    unique: true,
    partialFilterExpression: { activeTeam: { $exists: true } },
  },
);
eventEntrySchema.index({
  event: 1,
  status: 1,
  priorityDivision: 1,
  submittedAt: 1,
});
eventEntrySchema.index({ "roster.participant": 1, submittedAt: -1 });

module.exports = mongoose.model("EventEntry", eventEntrySchema);
