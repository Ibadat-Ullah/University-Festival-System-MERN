const mongoose = require("mongoose");

function isScoreAverage(value) {
  const score = Number(value?.toString?.());
  return Number.isFinite(score) && score >= 0 && score <= 100;
}

const rosterMemberSnapshotSchema = new mongoose.Schema(
  {
    participant: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    isCaptain: { type: Boolean, required: true },
  },
  { _id: false },
);

const rankedTeamSchema = new mongoose.Schema(
  {
    entry: { type: mongoose.Schema.Types.ObjectId, ref: "EventEntry", required: true },
    team: { type: mongoose.Schema.Types.ObjectId, ref: "Team", required: true },
    teamName: { type: String, required: true, trim: true, maxlength: 80 },
    rosterSnapshot: { type: [rosterMemberSnapshotSchema], required: true },
    designScoreSum: {
      type: Number,
      required: true,
      min: 0,
      max: 300,
      validate: Number.isInteger,
    },
    executionScoreSum: {
      type: Number,
      required: true,
      min: 0,
      max: 300,
      validate: Number.isInteger,
    },
    impactScoreSum: {
      type: Number,
      required: true,
      min: 0,
      max: 300,
      validate: Number.isInteger,
    },
    weightedTotalNumerator: {
      type: Number,
      required: true,
      min: 0,
      max: 30000,
      validate: Number.isInteger,
    },
    designAverage: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
      validate: { validator: isScoreAverage, message: "Design average must be between 0 and 100" },
    },
    executionAverage: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
      validate: { validator: isScoreAverage, message: "Execution average must be between 0 and 100" },
    },
    impactAverage: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
      validate: { validator: isScoreAverage, message: "Impact average must be between 0 and 100" },
    },
    weightedTotal: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
      validate: { validator: isScoreAverage, message: "Weighted total must be between 0 and 100" },
    },
    rank: { type: Number, required: true, min: 1, validate: Number.isInteger },
  },
  { _id: false },
);

rankedTeamSchema.pre("validate", function validateUnroundedRankingValues() {
  const memberIds = (this.rosterSnapshot || []).map(({ participant }) =>
    String(participant),
  );
  const captainCount = (this.rosterSnapshot || []).filter(
    ({ isCaptain }) => isCaptain,
  ).length;
  if (!memberIds.length || new Set(memberIds).size !== memberIds.length || captainCount !== 1) {
    this.invalidate("rosterSnapshot", "Ranked team requires a unique roster with one captain");
  }
  if (
    Number.isInteger(this.designScoreSum) &&
    Number.isInteger(this.executionScoreSum) &&
    Number.isInteger(this.impactScoreSum)
  ) {
    const expectedNumerator =
      this.designScoreSum * 20 +
      this.executionScoreSum * 45 +
      this.impactScoreSum * 35;
    if (this.weightedTotalNumerator !== expectedNumerator) {
      this.invalidate(
        "weightedTotalNumerator",
        "Weighted total numerator must match the unrounded criterion sums",
      );
    }
  }
});

const excludedTeamSchema = new mongoose.Schema(
  {
    entry: { type: mongoose.Schema.Types.ObjectId, ref: "EventEntry", required: true },
    team: { type: mongoose.Schema.Types.ObjectId, ref: "Team", required: true },
    teamName: { type: String, required: true, trim: true, maxlength: 80 },
    rosterSnapshot: { type: [rosterMemberSnapshotSchema], required: true },
    exclusionReason: { type: String, required: true, trim: true, maxlength: 500 },
  },
  { _id: false },
);

const resultPublicationSchema = new mongoose.Schema(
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
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Publication version must be a whole number",
      },
      immutable: true,
    },
    publishedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    publishedAt: { type: Date, required: true, immutable: true },
    rankings: { type: [rankedTeamSchema], required: true, default: undefined, immutable: true },
    excludedTeams: { type: [excludedTeamSchema], required: true, default: [], immutable: true },
    supersedes: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ResultPublication",
      default: null,
      immutable: true,
    },
    triggeredByAppealDecision: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AppealDecision",
      default: null,
      immutable: true,
    },
  },
  { timestamps: true, strict: "throw" },
);

resultPublicationSchema.pre("validate", function validatePublication() {
  const ranks = (this.rankings || []).map(({ rank }) => rank).sort((a, b) => a - b);
  if (!ranks.length) {
    this.invalidate("rankings", "A result publication requires at least one ranked team");
  }
  if (ranks.some((rank, index) => rank !== index + 1)) {
    this.invalidate("rankings", "Published ranks must be consecutive starting at one");
  }
  if (this.version === 1 && this.supersedes) {
    this.invalidate("supersedes", "The first publication cannot supersede a prior version");
  }
  if (this.version > 1 && !this.supersedes) {
    this.invalidate("supersedes", "A replacement publication must identify the prior version");
  }
  if (this.version === 1 && this.triggeredByAppealDecision) {
    this.invalidate(
      "triggeredByAppealDecision",
      "The first publication cannot be triggered by an appeal decision",
    );
  }
  const allEntryIds = [
    ...(this.rankings || []).map(({ entry }) => String(entry)),
    ...(this.excludedTeams || []).map(({ entry }) => String(entry)),
  ];
  if (new Set(allEntryIds).size !== allEntryIds.length) {
    this.invalidate("rankings", "An entry cannot appear more than once in a publication");
  }
});

resultPublicationSchema.index(
  { event: 1, version: 1 },
  { unique: true, name: "unique_event_result_publication_version" },
);
resultPublicationSchema.index({ event: 1, publishedAt: -1 });

module.exports = mongoose.model("ResultPublication", resultPublicationSchema);
