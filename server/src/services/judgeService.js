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
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const { isAttendanceQualified } = require("../utils/competitionEligibility");
const { findOverlappingScheduledEvents } = require("./scheduleConflictService");

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function assertRole(user, role) {
  if (!user || user.role !== role) {
    throw new ApiError(403, `Only ${role}s can use this action`);
  }
}

function assertId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, `${label} is invalid`);
  }
}

function assertOwnedEvent(event, user) {
  if (!event || !sameId(event.createdBy, user._id)) {
    throw new ApiError(404, "Owned event was not found");
  }
  if (event.status === "cancelled") {
    throw new ApiError(409, "Cancelled events cannot have judge assignments");
  }
  if (event.format !== "Competition") {
    throw new ApiError(409, "Only competitions can have judges");
  }
  if (event.attendanceState !== "not_open") {
    throw new ApiError(409, "Judge assignments are locked after attendance opens");
  }
}

function assignmentVersionFilter(version) {
  return version === 0
    ? {
        $or: [
          { judgeAssignmentVersion: 0 },
          { judgeAssignmentVersion: { $exists: false } },
        ],
      }
    : { judgeAssignmentVersion: version };
}

function validateAssignmentInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpected = Object.keys(input).find(
    (field) => !["judgeIds", "expectedVersion"].includes(field),
  );
  if (unexpected) throw new ApiError(400, `Unexpected field: ${unexpected}`);
  if (
    !Array.isArray(input.judgeIds) ||
    ![0, 3].includes(input.judgeIds.length)
  ) {
    throw new ApiError(400, "Select either zero or exactly three distinct judges");
  }
  input.judgeIds.forEach((id) => assertId(id, "Judge ID"));
  const judgeIds = input.judgeIds.map(String);
  if (judgeIds.length && new Set(judgeIds).size !== 3) {
    throw new ApiError(400, "Exactly three distinct judges must be selected");
  }
  if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 0) {
    throw new ApiError(400, "Expected assignment version must be a nonnegative whole number");
  }
  return { judgeIds, expectedVersion: input.expectedVersion };
}

async function getEventJudges(eventId, user) {
  assertRole(user, "organizer");
  assertId(eventId, "Event ID");
  const event = await Event.findById(eventId);
  if (!event || !sameId(event.createdBy, user._id)) {
    throw new ApiError(404, "Owned event was not found");
  }
  if (event.format !== "Competition") {
    throw new ApiError(409, "Only competitions can have judges");
  }
  const [assignments, judges, submittedRecord, submittedHead] = await Promise.all([
    EventJudgeAssignment.find({ event: event._id, state: "active" })
      .populate("judge", "name")
      .sort({ slot: 1 }),
    User.find({ role: "judge" }).select("name").sort({ name: 1 }),
    EvaluationSubmission.exists({ event: event._id }),
    JudgeEvaluation.exists({
      event: event._id,
      latestSubmissionVersion: { $gt: 0 },
    }),
  ]);
  const lockReason =
    event.attendanceState !== "not_open"
      ? "attendance"
      : submittedRecord || submittedHead
        ? "evaluation"
        : null;
  return {
    assignments: assignments.map(({ _id, slot, judge, assignedAt }) => ({
      id: String(_id),
      slot,
      assignedAt,
      judge: { id: String(judge._id), name: judge.name },
    })),
    judges: judges.map(({ _id, name }) => ({ id: String(_id), name })),
    expectedVersion: event.judgeAssignmentVersion || 0,
    locked: Boolean(lockReason),
    lockReason,
  };
}

async function updateEventJudges(eventId, input, user) {
  assertRole(user, "organizer");
  assertId(eventId, "Event ID");
  const values = validateAssignmentInput(input);

  try {
    return await mongoose.connection.transaction(async (session) => {
      const settings = await FestivalSettings.findOne({ key: "default" }).session(session);
      if (!settings?.festivalClock) {
        throw new ApiError(409, "Configure the festival clock before assigning judges");
      }
      const lockedSettings = await FestivalSettings.findOneAndUpdate(
        { _id: settings._id, festivalClock: settings.festivalClock },
        { $inc: { registrationLockVersion: 1 } },
        { new: true, runValidators: true, session, timestamps: false },
      );
      if (!lockedSettings) {
        throw new ApiError(409, "Festival clock changed; reload and retry");
      }

      const event = await Event.findById(eventId).session(session);
      assertOwnedEvent(event, user);
      if (event.programState === "scheduled" && values.judgeIds.length !== 3) {
        throw new ApiError(409, "A scheduled competition must retain exactly three judges");
      }
      if (
        (event.judgeAssignmentVersion || 0) !== values.expectedVersion
      ) {
        throw new ApiError(409, "Judge assignments changed; reload and retry");
      }
      const eventLock = await Event.updateOne(
        {
          _id: event._id,
          createdBy: user._id,
          status: event.status,
          scheduleVersion: event.scheduleVersion,
          attendanceState: "not_open",
          ...assignmentVersionFilter(values.expectedVersion),
        },
        { $inc: { registrationLockVersion: 1 } },
        { session, timestamps: false },
      );
      if (eventLock.matchedCount !== 1) {
        throw new ApiError(409, "Event changed; reload and retry judge assignments");
      }

      const judges = values.judgeIds.length
        ? await User.find({
            _id: { $in: values.judgeIds },
            role: "judge",
          })
            .select("_id")
            .session(session)
        : [];
      if (judges.length !== values.judgeIds.length) {
        throw new ApiError(400, "Each selected account must have the judge role");
      }
      for (const judgeId of [...values.judgeIds].sort()) {
        const userLock = await User.updateOne(
          { _id: judgeId, role: "judge" },
          { $inc: { registrationLockVersion: 1 } },
          { session, timestamps: false },
        );
        if (userLock.matchedCount !== 1) {
          throw new ApiError(409, "A selected judge account changed; reload and retry");
        }
      }

      const currentAssignments = await EventJudgeAssignment.find({
        event: event._id,
        state: "active",
      }).session(session);
      const currentJudgeIds = currentAssignments.map(({ judge }) => String(judge));
      const unchanged =
        currentJudgeIds.length === values.judgeIds.length &&
        values.judgeIds.every((judgeId) => currentJudgeIds.includes(judgeId));
      if (unchanged) {
        return {
          assignments: currentAssignments
            .sort((left, right) => left.slot - right.slot)
            .map((assignment) => ({
              id: String(assignment._id),
              slot: assignment.slot,
              judgeId: String(assignment.judge),
              assignedAt: assignment.assignedAt,
            })),
          expectedVersion: values.expectedVersion,
          unchanged: true,
        };
      }

      const hasSubmittedEvaluation =
        (await EvaluationSubmission.exists({ event: event._id }).session(session)) ||
        (await JudgeEvaluation.exists({
          event: event._id,
          latestSubmissionVersion: { $gt: 0 },
        }).session(session));
      if (hasSubmittedEvaluation) {
        throw new ApiError(409, "Judge assignments are fixed after an evaluation is submitted");
      }

      const conflicts = [];
      if (event.programState === "scheduled") {
        const overlappingEvents = await findOverlappingScheduledEvents(
          {
            eventId: event._id,
            festival: event.festival,
            programDay: event.programDay,
            sessionStartsAt: event.sessionStartsAt,
            sessionEndsAt: event.sessionEndsAt,
          },
          session,
        );
        const conflictingAssignments = overlappingEvents.length
          ? await EventJudgeAssignment.find({
              event: { $in: overlappingEvents.map(({ _id }) => _id) },
              judge: { $in: values.judgeIds },
              state: "active",
            })
              .select("event judge")
              .session(session)
          : [];
        const eventById = new Map(
          overlappingEvents.map((overlap) => [String(overlap._id), overlap]),
        );
        for (const assignment of conflictingAssignments) {
          const conflictingEvent = eventById.get(String(assignment.event));
          if (!conflictingEvent) continue;
          conflicts.push({
            judgeId: String(assignment.judge),
            conflictingEventId: String(conflictingEvent._id),
            conflictingEventCode: conflictingEvent.eventCode,
            programDay: conflictingEvent.programDay,
            sessionStartsAt: conflictingEvent.sessionStartsAt,
            sessionEndsAt: conflictingEvent.sessionEndsAt,
          });
        }
      }
      if (conflicts.length) {
        throw new ApiError(409, "One or more selected judges have overlapping sessions", conflicts);
      }

      if (currentAssignments.length) {
        await JudgeEvaluation.deleteMany(
          {
            assignment: { $in: currentAssignments.map(({ _id }) => _id) },
            latestSubmissionVersion: 0,
          },
          { session },
        );
      }

      const nextVersion = values.expectedVersion + 1;
      const updatedVersion = await Event.updateOne(
        {
          _id: event._id,
          ...assignmentVersionFilter(values.expectedVersion),
        },
        { $inc: { judgeAssignmentVersion: 1 } },
        { session, timestamps: false },
      );
      if (updatedVersion.matchedCount !== 1) {
        throw new ApiError(409, "Judge assignments changed; reload and retry");
      }

      for (const assignment of currentAssignments) {
        await EventJudgeAssignment.updateOne(
          { _id: assignment._id, state: "active" },
          {
            $set: {
              state: "revoked",
              revokedAt: settings.festivalClock,
              revokedBy: user._id,
            },
          },
          { session },
        );
        await AuditRecord.create(
          [
            {
              event: event._id,
              eventCode: event.eventCode,
              action: "judge_assignment_revoked",
              actorType: "user",
              actor: user._id,
              festivalAt: settings.festivalClock,
              relatedModel: "EventJudgeAssignment",
              relatedRecord: assignment._id,
              before: { judge: String(assignment.judge), slot: assignment.slot },
              after: { state: "revoked" },
              idempotencyKey: `judge-assignment-revoked:${event.id}:${nextVersion}:${assignment.id}`,
            },
          ],
          { session },
        );
      }

      const createdAssignments = values.judgeIds.length
        ? await EventJudgeAssignment.create(
            values.judgeIds.map((judge, index) => ({
              event: event._id,
              judge,
              slot: index + 1,
              assignedBy: user._id,
              assignedAt: settings.festivalClock,
            })),
            { session },
          )
        : [];
      if (createdAssignments.length) {
        await AuditRecord.create(
          createdAssignments.map((assignment) => ({
          event: event._id,
          eventCode: event.eventCode,
          action: "judge_assigned",
          actorType: "user",
          actor: user._id,
          festivalAt: settings.festivalClock,
          relatedModel: "EventJudgeAssignment",
          relatedRecord: assignment._id,
          after: {
            judge: String(assignment.judge),
            slot: assignment.slot,
          },
          idempotencyKey: `judge-assigned:${event.id}:${nextVersion}:${assignment.id}`,
          })),
          { session },
        );
      }
      return {
        assignments: createdAssignments.map((assignment) => ({
          id: String(assignment._id),
          slot: assignment.slot,
          judgeId: String(assignment.judge),
          assignedAt: assignment.assignedAt,
        })),
        expectedVersion: nextVersion,
        unchanged: false,
      };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "Judge assignments changed concurrently; reload and retry");
    }
    throw error;
  }
}

async function getJudgeDashboard(user) {
  assertRole(user, "judge");
  const assignments = await EventJudgeAssignment.find({
    judge: user._id,
    state: "active",
  })
    .select("event slot")
    .sort({ event: 1, slot: 1 });
  const eventIds = [...new Set(assignments.map(({ event }) => String(event)))];
  if (!eventIds.length) return { assignments: [] };

  const events = await Event.find({
    _id: { $in: eventIds },
    format: "Competition",
    status: { $ne: "cancelled" },
  }).select(
    "eventCode title programState venue programDay sessionStartsAt sessionEndsAt attendanceState",
  );
  const assignmentByEvent = new Map(
    assignments.map(({ event, slot }) => [String(event), slot]),
  );
  const finalAttendance = await AttendanceRecord.find({
    event: { $in: events.map(({ _id }) => _id) },
    state: "final",
  }).select("event entry rosterSnapshot decisions state");
  const presentAttendance = finalAttendance.filter(
    (record) =>
      isAttendanceQualified(record.rosterSnapshot, record.decisions),
  );
  const confirmedEntries = presentAttendance.length
    ? await EventEntry.find({
        _id: { $in: presentAttendance.map(({ entry }) => entry) },
        status: "confirmed",
      }).select("_id event teamName roster")
    : [];
  const settledInvoices = confirmedEntries.length
    ? await Invoice.find({
        entry: { $in: confirmedEntries.map(({ _id }) => _id) },
        status: "settled",
        balancePkr: 0,
      }).select("entry")
    : [];
  const eligibleEntryIds = new Set(settledInvoices.map(({ entry }) => String(entry)));
  const attendanceByEntry = new Map(
    presentAttendance.map((record) => [String(record.entry), record]),
  );
  const eligibleEntries = confirmedEntries.filter(({ _id }) =>
    eligibleEntryIds.has(String(_id)),
  );
  const evaluations = eligibleEntries.length
    ? await JudgeEvaluation.find({
        judge: user._id,
        event: { $in: events.map(({ _id }) => _id) },
        entry: { $in: eligibleEntries.map(({ _id }) => _id) },
        assignment: { $in: assignments.map(({ _id }) => _id) },
      }).select("event entry state latestSubmissionVersion")
    : [];
  const evaluationByEntry = new Map(
    evaluations.map((evaluation) => [
      `${String(evaluation.event)}:${String(evaluation.entry)}`,
      evaluation,
    ]),
  );
  const teamsByEvent = new Map();
  for (const entry of eligibleEntries) {
    const attendance = attendanceByEntry.get(String(entry._id));
    const eventId = String(entry.event || attendance.event);
    const evaluation = evaluationByEntry.get(`${eventId}:${String(entry._id)}`);
    const team = {
      entryId: String(entry._id),
      name: entry.teamName || "Individual entrant",
      members: attendance.rosterSnapshot.map(({ name }) => name),
      evaluation: evaluation
        ? {
            state: evaluation.state,
            latestSubmissionVersion: evaluation.latestSubmissionVersion,
          }
        : { state: "not_started", latestSubmissionVersion: 0 },
    };
    const eventTeams = teamsByEvent.get(eventId) || [];
    eventTeams.push(team);
    teamsByEvent.set(eventId, eventTeams);
  }

  return {
    assignments: events
      .map((event) => {
        const teams = teamsByEvent.get(String(event._id)) || [];
        return {
          event: {
            id: String(event._id),
            eventCode: event.eventCode,
            title: event.title,
            programState: event.programState,
            venue: event.programState === "scheduled" ? event.venue : null,
            programDay: event.programState === "scheduled" ? event.programDay : null,
            sessionStartsAt:
              event.programState === "scheduled" ? event.sessionStartsAt : null,
            sessionEndsAt:
              event.programState === "scheduled" ? event.sessionEndsAt : null,
            timezone: "Asia/Karachi",
            attendanceState: event.attendanceState,
          },
          slot: assignmentByEvent.get(String(event._id)),
          eligibleTeams: teams,
          progress: {
            submitted: teams.filter(
              ({ evaluation }) => evaluation.state === "submitted",
            ).length,
            total: teams.length,
          },
        };
      })
      .sort((left, right) =>
        (left.event.sessionStartsAt?.getTime() || 0) -
        (right.event.sessionStartsAt?.getTime() || 0),
      ),
  };
}

module.exports = {
  getEventJudges,
  getJudgeDashboard,
  updateEventJudges,
};
