const mongoose = require("mongoose");
const AttendanceRecord = require("../models/AttendanceRecord");
const AuditRecord = require("../models/AuditRecord");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const EventJudgeAssignment = require("../models/EventJudgeAssignment");
const EvaluationSubmission = require("../models/EvaluationSubmission");
const FestivalSettings = require("../models/FestivalSettings");
const Invoice = require("../models/Invoice");
const JudgeEvaluation = require("../models/JudgeEvaluation");
const ResultPublication = require("../models/ResultPublication");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const { isAttendanceQualified } = require("../utils/competitionEligibility");

const scoreCriteria = ["design", "execution", "impact"];

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function assertId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, `${label} is invalid`);
  }
}

function assertJudge(user) {
  if (!user || user.role !== "judge") {
    throw new ApiError(403, "Only judges can manage evaluations");
  }
}

function validateScores(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Scores must be a JSON object");
  }
  const unexpected = Object.keys(input).filter(
    (criterion) => !scoreCriteria.includes(criterion),
  );
  if (unexpected.length) {
    throw new ApiError(400, `Unsupported score criteria: ${unexpected.join(", ")}`);
  }
  for (const criterion of scoreCriteria) {
    if (!Object.prototype.hasOwnProperty.call(input, criterion)) {
      throw new ApiError(400, `Provide a value for ${criterion}`);
    }
    const score = input[criterion];
    if (
      score !== null &&
      (!Number.isInteger(score) || score < 0 || score > 100)
    ) {
      throw new ApiError(
        400,
        `${criterion[0].toUpperCase()}${criterion.slice(1)} score must be a whole number from 0 to 100`,
      );
    }
  }
  return Object.fromEntries(
    scoreCriteria.map((criterion) => [criterion, input[criterion]]),
  );
}

function validateExpectedVersion(value) {
  if (!Number.isInteger(value) || value < 0) {
    throw new ApiError(400, "Expected submission version must be a nonnegative whole number");
  }
}

function validateExpectedRevision(value) {
  if (!Number.isInteger(value) || value < 0) {
    throw new ApiError(400, "Expected evaluation revision must be a nonnegative whole number");
  }
}

function assignmentVersionCondition(version = 0) {
  return version
    ? { judgeAssignmentVersion: version }
    : {
        $or: [
          { judgeAssignmentVersion: 0 },
          { judgeAssignmentVersion: { $exists: false } },
        ],
      };
}

function assertBodyFields(input, allowedFields, label) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpected = Object.keys(input).filter(
    (key) => !allowedFields.includes(key),
  );
  if (unexpected.length) {
    throw new ApiError(400, `Unsupported ${label} fields: ${unexpected.join(", ")}`);
  }
}

async function lockFestivalClock(session) {
  const settings = await FestivalSettings.findOne({ key: "default" }).session(session);
  if (!settings?.festivalClock) {
    throw new ApiError(409, "Festival clock is not configured");
  }
  const locked = await FestivalSettings.findOneAndUpdate(
    { _id: settings._id, festivalClock: settings.festivalClock },
    { $inc: { registrationLockVersion: 1 } },
    { new: true, runValidators: true, session, timestamps: false },
  );
  if (!locked) {
    throw new ApiError(409, "Festival clock changed; reload and retry");
  }
  return settings;
}

async function lockEvent(event, session) {
  const result = await Event.updateOne(
    {
      _id: event._id,
      status: event.status,
      format: "Competition",
      attendanceState: "final",
      scheduleVersion: event.scheduleVersion,
      ...assignmentVersionCondition(event.judgeAssignmentVersion || 0),
    },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (result.matchedCount !== 1) {
    throw new ApiError(409, "Competition changed; reload and retry");
  }
}

async function getEligibleContext(eventId, entryId, judge, session) {
  const eventQuery = Event.findById(eventId);
  const event = await (session ? eventQuery.session(session) : eventQuery);
  if (!event || event.status === "cancelled") {
    throw new ApiError(404, "Assigned competition was not found");
  }
  if (event.format !== "Competition") {
    throw new ApiError(409, "Workshops do not have score evaluations");
  }
  if (event.status !== "published" || event.programState !== "scheduled") {
    throw new ApiError(409, "Evaluations require a published, scheduled competition");
  }
  if (event.attendanceState !== "final") {
    throw new ApiError(409, "Evaluations are available after attendance is finalized");
  }

  const assignmentQuery = EventJudgeAssignment.findOne({
    event: event._id,
    judge: judge._id,
    state: "active",
  });
  const assignment = await (session
    ? assignmentQuery.session(session)
    : assignmentQuery);
  if (!assignment) {
    throw new ApiError(404, "Active judge assignment was not found");
  }

  const entryQuery = EventEntry.findOne({
    _id: entryId,
    event: event._id,
    status: "confirmed",
  });
  const entry = await (session ? entryQuery.session(session) : entryQuery);
  if (!entry) {
    throw new ApiError(404, "Eligible competition team was not found");
  }
  const attendanceQuery = AttendanceRecord.findOne({
    event: event._id,
    entry: entry._id,
    state: "final",
  });
  const attendance = await (session
    ? attendanceQuery.session(session)
    : attendanceQuery);
  if (
    !attendance ||
    !isAttendanceQualified(attendance.rosterSnapshot, attendance.decisions)
  ) {
    throw new ApiError(
      403,
      "The captain and at least 75% of this team's roster must be present",
    );
  }

  const invoiceQuery = Invoice.findOne({ entry: entry._id });
  const invoice = await (session ? invoiceQuery.session(session) : invoiceQuery);
  if (
    !invoice ||
    invoice.status !== "settled" ||
    invoice.balancePkr !== 0 ||
    invoice.verifiedAmountPkr !== invoice.amountDuePkr
  ) {
    throw new ApiError(403, "This team's invoice must be fully settled before judging");
  }
  return { event, entry, assignment };
}

function presentScore(score) {
  if (!score) return null;
  return {
    design: score.design,
    execution: score.execution,
    impact: score.impact,
  };
}

function presentSubmission(submission) {
  return {
    version: submission.version,
    scores: {
      design: submission.design,
      execution: submission.execution,
      impact: submission.impact,
    },
    author: String(submission.judge),
    submittedAt: submission.submittedAt,
  };
}

async function getEvaluation(eventId, entryId, user) {
  assertJudge(user);
  assertId(eventId, "Event ID");
  assertId(entryId, "Entry ID");
  const { event, entry, assignment } = await getEligibleContext(
    eventId,
    entryId,
    user,
  );
  const evaluation = await JudgeEvaluation.findOne({
    event: event._id,
    entry: entry._id,
    assignment: assignment._id,
    judge: user._id,
  });
  const history = evaluation
    ? await EvaluationSubmission.find({
        evaluation: evaluation._id,
        event: event._id,
        entry: entry._id,
        judge: user._id,
      }).sort({ version: 1 })
    : [];
  const publication = await ResultPublication.exists({ event: event._id });
  return {
    evaluation: evaluation
      ? {
          id: String(evaluation._id),
          scores: presentScore(evaluation.draftScores),
          draftUpdatedAt: evaluation.draftUpdatedAt,
          latestSubmissionVersion: evaluation.latestSubmissionVersion,
          state: evaluation.state,
          revision: evaluation.__v,
        }
      : {
          id: null,
          scores: null,
          draftUpdatedAt: null,
          latestSubmissionVersion: 0,
          state: "draft",
          revision: 0,
        },
    history: history.map(presentSubmission),
    published: Boolean(publication),
  };
}

async function saveDraft(eventId, entryId, input, user) {
  assertJudge(user);
  assertId(eventId, "Event ID");
  assertId(entryId, "Entry ID");
  assertBodyFields(input, ["scores", "expectedVersion", "expectedRevision"], "draft");
  if (!Object.prototype.hasOwnProperty.call(input, "scores")) {
    throw new ApiError(400, "Scores are required");
  }
  const scores = validateScores(input.scores);
  if (input.expectedVersion !== undefined) {
    validateExpectedVersion(input.expectedVersion);
  }
  validateExpectedRevision(input.expectedRevision);

  try {
    return await mongoose.connection.transaction(async (session) => {
      const settings = await lockFestivalClock(session);
      const { event, entry, assignment } = await getEligibleContext(
        eventId,
        entryId,
        user,
        session,
      );
      await lockEvent(event, session);
      const judgeLock = await User.updateOne(
        { _id: user._id, role: "judge" },
        { $inc: { registrationLockVersion: 1 } },
        { session, timestamps: false },
      );
      if (judgeLock.matchedCount !== 1) {
        throw new ApiError(409, "Judge account changed; reload and retry");
      }
      if (await ResultPublication.exists({ event: event._id }).session(session)) {
        throw new ApiError(409, "Evaluations cannot be changed after results are published");
      }

      let evaluation = await JudgeEvaluation.findOne({
        event: event._id,
        entry: entry._id,
        assignment: assignment._id,
        judge: user._id,
      }).session(session);
      if (
        evaluation &&
        (evaluation.__v !== input.expectedRevision ||
          (input.expectedVersion !== undefined &&
            evaluation.latestSubmissionVersion !== input.expectedVersion))
      ) {
        throw new ApiError(409, "Evaluation changed; reload before saving the draft");
      }
      if (!evaluation && input.expectedRevision !== 0) {
        throw new ApiError(409, "Evaluation changed; reload before saving the draft");
      }
      if (!evaluation) {
        evaluation = new JudgeEvaluation({
          event: event._id,
          entry: entry._id,
          assignment: assignment._id,
          judge: user._id,
        });
      }
      evaluation.draftScores = scores;
      evaluation.draftUpdatedAt = settings.festivalClock;
      evaluation.state =
        evaluation.latestSubmissionVersion > 0 ? "submitted" : "draft";
      await evaluation.save({ session });
      return {
        evaluation: {
          id: String(evaluation._id),
          scores: presentScore(evaluation.draftScores),
          draftUpdatedAt: evaluation.draftUpdatedAt,
          latestSubmissionVersion: evaluation.latestSubmissionVersion,
          state: evaluation.state,
          revision: evaluation.__v,
        },
      };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "Evaluation changed concurrently; reload and retry");
    }
    if (error.name === "VersionError") {
      throw new ApiError(409, "Evaluation changed concurrently; reload and retry");
    }
    throw error;
  }
}

async function submitEvaluation(eventId, entryId, input, user) {
  assertJudge(user);
  assertId(eventId, "Event ID");
  assertId(entryId, "Entry ID");
  assertBodyFields(input, ["expectedVersion", "expectedRevision"], "submission");
  validateExpectedVersion(input.expectedVersion);
  validateExpectedRevision(input.expectedRevision);

  try {
    return await mongoose.connection.transaction(async (session) => {
      const settings = await lockFestivalClock(session);
      const { event, entry, assignment } = await getEligibleContext(
        eventId,
        entryId,
        user,
        session,
      );
      await lockEvent(event, session);
      const judgeLock = await User.updateOne(
        { _id: user._id, role: "judge" },
        { $inc: { registrationLockVersion: 1 } },
        { session, timestamps: false },
      );
      if (judgeLock.matchedCount !== 1) {
        throw new ApiError(409, "Judge account changed; reload and retry");
      }
      if (await ResultPublication.exists({ event: event._id }).session(session)) {
        throw new ApiError(409, "Evaluations cannot be changed after results are published");
      }
      const evaluation = await JudgeEvaluation.findOne({
        event: event._id,
        entry: entry._id,
        assignment: assignment._id,
        judge: user._id,
      }).session(session);
      if (!evaluation) {
        throw new ApiError(409, "Save an evaluation draft before submitting scores");
      }
      if (evaluation.latestSubmissionVersion !== input.expectedVersion) {
        throw new ApiError(409, "Evaluation changed; reload before submitting scores");
      }
      if (evaluation.__v !== input.expectedRevision) {
        throw new ApiError(409, "Evaluation changed; reload before submitting scores");
      }
      const scores = presentScore(evaluation.draftScores);
      if (
        !scores ||
        scoreCriteria.some(
          (criterion) =>
            !Number.isInteger(scores[criterion]) ||
            scores[criterion] < 0 ||
            scores[criterion] > 100,
        )
      ) {
        throw new ApiError(400, "All three whole-number scores from 0 to 100 are required before submission");
      }

      const version = evaluation.latestSubmissionVersion + 1;
      if (evaluation.latestSubmissionVersion > 0) {
        const previous = await EvaluationSubmission.findOne({
          evaluation: evaluation._id,
          version: evaluation.latestSubmissionVersion,
          judge: user._id,
        }).session(session);
        if (
          previous &&
          scoreCriteria.every((criterion) => previous[criterion] === scores[criterion])
        ) {
          throw new ApiError(409, "Change at least one score before submitting a revision");
        }
      }
      const [submission] = await EvaluationSubmission.create(
        [
          {
            evaluation: evaluation._id,
            event: event._id,
            entry: entry._id,
            judge: user._id,
            version,
            ...scores,
            submittedAt: settings.festivalClock,
          },
        ],
        { session },
      );
      evaluation.latestSubmissionVersion = version;
      evaluation.state = "submitted";
      await evaluation.save({ session });
      await AuditRecord.create(
        [
          {
            event: event._id,
            eventCode: event.eventCode,
            action: "evaluation_submitted",
            actorType: "user",
            actor: user._id,
            festivalAt: settings.festivalClock,
            relatedModel: "EvaluationSubmission",
            relatedRecord: submission._id,
            before:
              version > 1
                ? { version: version - 1 }
                : null,
            after: { version, ...scores },
            idempotencyKey: `evaluation-submitted:${String(evaluation._id)}:${version}`,
          },
        ],
        { session },
      );
      return {
        submission: presentSubmission(submission),
        latestSubmissionVersion: version,
        state: evaluation.state,
        revision: evaluation.__v,
      };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "Evaluation version already exists; reload and retry");
    }
    if (error.name === "VersionError") {
      throw new ApiError(409, "Evaluation changed concurrently; reload and retry");
    }
    throw error;
  }
}

module.exports = {
  getEvaluation,
  saveDraft,
  submitEvaluation,
};
