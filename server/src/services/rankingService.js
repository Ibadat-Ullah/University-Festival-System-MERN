const mongoose = require("mongoose");
const AttendanceRecord = require("../models/AttendanceRecord");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const EventJudgeAssignment = require("../models/EventJudgeAssignment");
const EvaluationSubmission = require("../models/EvaluationSubmission");
const Invoice = require("../models/Invoice");
const JudgeEvaluation = require("../models/JudgeEvaluation");
const ApiError = require("../utils/ApiError");
const { assessCompetitionAttendance } = require("../utils/competitionEligibility");

const REQUIRED_JUDGE_COUNT = 3;
const SCORE_DENOMINATOR = REQUIRED_JUDGE_COUNT;
const WEIGHTS = {
  design: 20,
  execution: 45,
  impact: 35,
};

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function assertId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, `${label} is invalid`);
  }
}

function scoreSums(submissions) {
  return submissions.reduce(
    (sums, submission) => ({
      design: sums.design + submission.design,
      execution: sums.execution + submission.execution,
      impact: sums.impact + submission.impact,
    }),
    { design: 0, execution: 0, impact: 0 },
  );
}

function roundHalfUp(numerator, denominator) {
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

function toTwoDecimalString(numerator, denominator) {
  const cents = roundHalfUp(numerator * 100, denominator);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

function toDecimal128(numerator, denominator) {
  return mongoose.Types.Decimal128.fromString(
    toTwoDecimalString(numerator, denominator),
  );
}

function rosterSnapshotFromEntry(entry) {
  return (entry.roster || []).map((member) => ({
    participant: member.participant,
    name: member.name,
    isCaptain: sameId(member.participant, entry.captain),
  }));
}

function presentExcludedTeam(entry, rosterSnapshot, exclusionReason) {
  return {
    entry: entry._id,
    team: entry.team,
    teamName: entry.teamName || entry.captainSnapshot?.name || "Competition entry",
    rosterSnapshot,
    exclusionReason,
  };
}

function makeRankedTeam(
  entry,
  rosterSnapshot,
  submissions,
  originalOrder,
  submittedAt,
) {
  const sums = scoreSums(submissions);
  const weightedTotalNumerator =
    sums.design * WEIGHTS.design +
    sums.execution * WEIGHTS.execution +
    sums.impact * WEIGHTS.impact;
  return {
    entry: entry._id,
    team: entry.team,
    teamName: entry.teamName || entry.captainSnapshot?.name || "Competition entry",
    rosterSnapshot,
    designScoreSum: sums.design,
    executionScoreSum: sums.execution,
    impactScoreSum: sums.impact,
    weightedTotalNumerator,
    designAverage: toDecimal128(sums.design, SCORE_DENOMINATOR),
    executionAverage: toDecimal128(sums.execution, SCORE_DENOMINATOR),
    impactAverage: toDecimal128(sums.impact, SCORE_DENOMINATOR),
    weightedTotal: toDecimal128(
      weightedTotalNumerator,
      SCORE_DENOMINATOR * 100,
    ),
    rank: 0,
    originalOrder,
    submittedAt,
  };
}

function compareRankedTeams(left, right) {
  if (left.weightedTotalNumerator !== right.weightedTotalNumerator) {
    return right.weightedTotalNumerator - left.weightedTotalNumerator;
  }
  if (left.executionScoreSum !== right.executionScoreSum) {
    return right.executionScoreSum - left.executionScoreSum;
  }
  const leftSubmittedAt = new Date(left.submittedAt).getTime();
  const rightSubmittedAt = new Date(right.submittedAt).getTime();
  if (leftSubmittedAt !== rightSubmittedAt) {
    return leftSubmittedAt - rightSubmittedAt;
  }
  return left.originalOrder - right.originalOrder;
}

function calculateRankings(qualifiedTeams) {
  const rankings = [...qualifiedTeams]
    .sort(compareRankedTeams)
    .map((team, index) => {
      const { originalOrder: _originalOrder, submittedAt: _submittedAt, ...ranking } =
        team;
      return { ...ranking, rank: index + 1 };
    });
  return rankings;
}

function applyCertifiedCriterionScore(team, criterion, score) {
  const field = criterion.toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(WEIGHTS, field)) {
    throw new ApiError(400, "Unsupported certified score criterion");
  }
  if (!Number.isInteger(score) || score < 0 || score > 100) {
    throw new ApiError(400, "Certified score must be a whole number from 0 to 100");
  }
  team[`${field}ScoreSum`] = score * SCORE_DENOMINATOR;
  team[`${field}Average`] = mongoose.Types.Decimal128.fromString(
    `${score}.00`,
  );
  team.weightedTotalNumerator =
    team.designScoreSum * WEIGHTS.design +
    team.executionScoreSum * WEIGHTS.execution +
    team.impactScoreSum * WEIGHTS.impact;
  team.weightedTotal = toDecimal128(
    team.weightedTotalNumerator,
    SCORE_DENOMINATOR * 100,
  );
  return team;
}

function classifyCompetitionEntries(entries, attendanceRecords, invoices) {
  const attendanceByEntry = new Map(
    attendanceRecords
      .filter((record) => record.state === "final")
      .map((record) => [String(record.entry), record]),
  );
  const invoiceByEntry = new Map(
    invoices.map((invoice) => [String(invoice.entry), invoice]),
  );
  const qualifiedTeams = [];
  const excludedTeams = [];

  for (const [originalOrder, entry] of entries.entries()) {
    const attendance = attendanceByEntry.get(String(entry._id));
    const rosterSnapshot = attendance?.rosterSnapshot?.length
      ? attendance.rosterSnapshot
      : rosterSnapshotFromEntry(entry);
    if (!attendance) {
      excludedTeams.push(
        presentExcludedTeam(
          entry,
          rosterSnapshot,
          "Final attendance was not recorded for this team.",
        ),
      );
      continue;
    }

    const attendanceResult = assessCompetitionAttendance(
      attendance.rosterSnapshot,
      attendance.decisions,
    );
    if (!attendanceResult.qualified) {
      excludedTeams.push(
        presentExcludedTeam(entry, rosterSnapshot, attendanceResult.reason),
      );
      continue;
    }

    const invoice = invoiceByEntry.get(String(entry._id));
    if (
      !invoice ||
      invoice.status !== "settled" ||
      invoice.balancePkr !== 0 ||
      invoice.verifiedAmountPkr !== invoice.amountDuePkr
    ) {
      excludedTeams.push(
        presentExcludedTeam(
          entry,
          rosterSnapshot,
          "The team's invoice is not fully settled.",
        ),
      );
      continue;
    }
    qualifiedTeams.push({
      entry,
      rosterSnapshot,
      originalOrder,
      submittedAt: entry.submittedAt,
    });
  }
  return { qualifiedTeams, excludedTeams };
}

function collectCurrentSubmissions(evaluations, submissions, assignments) {
  const evaluationById = new Map(
    evaluations.map((evaluation) => [String(evaluation._id), evaluation]),
  );
  const assignmentByJudgeId = new Map(
    assignments.map((assignment) => [String(assignment.judge), assignment]),
  );
  const currentSubmissionByEvaluation = new Map();
  for (const submission of submissions) {
    const evaluation = evaluationById.get(String(submission.evaluation));
    if (
      evaluation &&
      evaluation.latestSubmissionVersion === submission.version &&
      sameId(evaluation.event, submission.event) &&
      sameId(evaluation.entry, submission.entry) &&
      sameId(evaluation.judge, submission.judge)
    ) {
      currentSubmissionByEvaluation.set(String(evaluation._id), submission);
    }
  }

  const currentByEntry = new Map();
  for (const evaluation of evaluations) {
    const judgeKey = String(evaluation.judge);
    const assignment = assignmentByJudgeId.get(judgeKey);
    const submission = currentSubmissionByEvaluation.get(String(evaluation._id));
    if (
      evaluation.state !== "submitted" ||
      !assignment ||
      !sameId(evaluation.assignment, assignment._id) ||
      !submission
    ) {
      continue;
    }
    const entryKey = String(evaluation.entry);
    const current = currentByEntry.get(entryKey) || new Map();
    current.set(judgeKey, submission);
    currentByEntry.set(entryKey, current);
  }
  return currentByEntry;
}

function requireThreeCurrentSubmissions(entryId, currentByEntry, judgeIds) {
  const current = currentByEntry.get(String(entryId));
  if (
    !current ||
    judgeIds.some((judgeId) => !current.has(judgeId)) ||
    current.size !== REQUIRED_JUDGE_COUNT
  ) {
    throw new ApiError(
      409,
      "Every attendance-qualified team must have a current submission from all three assigned judges",
    );
  }
  return [...current.values()];
}

async function calculateEventRankings(eventId, session) {
  assertId(eventId, "Event ID");
  if (!session?.inTransaction?.()) {
    throw new ApiError(
      409,
      "Ranking calculations must run inside a database transaction",
    );
  }
  let eventQuery = Event.findById(eventId);
  eventQuery = eventQuery.session(session);
  const event = await eventQuery;
  if (!event) throw new ApiError(404, "Competition was not found");
  if (event.status !== "published" || event.format !== "Competition") {
    throw new ApiError(409, "Rankings require a published competition");
  }
  if (event.programState !== "scheduled") {
    throw new ApiError(409, "Rankings require a scheduled competition");
  }
  if (event.attendanceState !== "final") {
    throw new ApiError(409, "Rankings require finalized attendance");
  }

  let assignmentQuery = EventJudgeAssignment.find({
    event: event._id,
    state: "active",
  }).select("_id judge slot");
  assignmentQuery = assignmentQuery.session(session);
  const assignments = await assignmentQuery;
  const judgeIds = [...new Set(assignments.map(({ judge }) => String(judge)))];
  if (assignments.length !== REQUIRED_JUDGE_COUNT || judgeIds.length !== REQUIRED_JUDGE_COUNT) {
    throw new ApiError(409, "A competition requires exactly three distinct active judges");
  }

  let entryQuery = EventEntry.find({
    event: event._id,
    eventFormat: "Competition",
    status: "confirmed",
  })
    .select("_id event team teamName captain captainSnapshot roster submittedAt status")
    .sort({ submittedAt: 1, _id: 1 });
  entryQuery = entryQuery.session(session);
  const entries = await entryQuery;
  let attendanceQuery = AttendanceRecord.find({
    event: event._id,
    state: "final",
  }).select("entry state rosterSnapshot decisions");
  attendanceQuery = attendanceQuery.session(session);
  const attendanceRecords = await attendanceQuery;
  let invoiceQuery = entries.length
    ? Invoice.find({ entry: { $in: entries.map(({ _id }) => _id) } }).select(
        "entry status amountDuePkr verifiedAmountPkr balancePkr",
      )
    : null;
  if (invoiceQuery) invoiceQuery = invoiceQuery.session(session);
  const invoices = invoiceQuery ? await invoiceQuery : [];
  const { qualifiedTeams, excludedTeams } = classifyCompetitionEntries(
    entries,
    attendanceRecords,
    invoices,
  );

  if (!qualifiedTeams.length) {
    return {
      event,
      rankings: [],
      rankingCandidates: [],
      excludedTeams,
    };
  }

  const eligibleEntryIds = qualifiedTeams.map(({ entry }) => entry._id);
  const assignmentIds = assignments.map(({ _id }) => _id);
  let evaluationQuery = JudgeEvaluation.find({
    event: event._id,
    entry: { $in: eligibleEntryIds },
    assignment: { $in: assignmentIds },
    judge: { $in: assignments.map(({ judge }) => judge) },
    state: "submitted",
    latestSubmissionVersion: { $gt: 0 },
  }).select("_id event entry assignment judge latestSubmissionVersion state");
  evaluationQuery = evaluationQuery.session(session);
  const evaluations = await evaluationQuery;
  let submissionQuery = EvaluationSubmission.find({
    event: event._id,
    entry: { $in: eligibleEntryIds },
    evaluation: { $in: evaluations.map(({ _id }) => _id) },
    judge: { $in: assignments.map(({ judge }) => judge) },
  }).select("evaluation event entry judge version design execution impact");
  submissionQuery = submissionQuery.session(session);
  const submissions = await submissionQuery;
  const currentByEntry = collectCurrentSubmissions(
    evaluations,
    submissions,
    assignments,
  );

  const rankedTeams = [];
  for (const qualified of qualifiedTeams) {
    const currentSubmissions = requireThreeCurrentSubmissions(
      qualified.entry._id,
      currentByEntry,
      judgeIds,
    );
    rankedTeams.push(makeRankedTeam(
      qualified.entry,
      qualified.rosterSnapshot,
      currentSubmissions,
      qualified.originalOrder,
      qualified.submittedAt,
    ));
  }

  return {
    event,
    rankings: calculateRankings(rankedTeams),
    rankingCandidates: rankedTeams,
    excludedTeams,
  };
}

module.exports = {
  applyCertifiedCriterionScore,
  calculateEventRankings,
  calculateRankings,
  classifyCompetitionEntries,
  collectCurrentSubmissions,
  makeRankedTeam,
  requireThreeCurrentSubmissions,
  roundHalfUp,
  toTwoDecimalString,
};
