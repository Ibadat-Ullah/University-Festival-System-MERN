const mongoose = require("mongoose");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const EventJudgeAssignment = require("../models/EventJudgeAssignment");
const EventSessionAllocation = require("../models/EventSessionAllocation");
const AuditRecord = require("../models/AuditRecord");
const FestivalSettings = require("../models/FestivalSettings");
const Notification = require("../models/Notification");
const User = require("../models/User");
const Venue = require("../models/Venue");
const ApiError = require("../utils/ApiError");
const {
  findOverlappingScheduledEvents,
  findParticipantScheduleConflicts,
} = require("./scheduleConflictService");
const {
  isDateOnly,
  isKarachiSessionBoundary,
  isSessionOnKarachiDay,
} = require("../utils/task3ModelValidation");
const waitlistService = require("./waitlistService");

const writableFields = [
  "venueId",
  "programDay",
  "startTime",
  "endTime",
  "expectedVersion",
];

async function getCurrentAllocation(eventId, user) {
  assertObjectId(eventId, "Event ID");
  const event = await Event.findById(eventId).populate(
    "venueRef",
    "code name seatCount",
  );
  if (!event) throw new ApiError(404, "Event not found");
  assertEventOwner(event, user);

  if (event.programState !== "scheduled") {
    return { allocation: null, expectedVersion: event.scheduleVersion };
  }

  return {
    allocation: {
      eventId: event.id,
      eventCode: event.eventCode,
      venue: event.venueRef,
      programDay: event.programDay,
      sessionStartsAt: event.sessionStartsAt,
      sessionEndsAt: event.sessionEndsAt,
      timezone: "Asia/Karachi",
      version: event.scheduleVersion,
    },
    expectedVersion: event.scheduleVersion,
  };
}

async function scheduleEvent(eventId, input, user) {
  assertObjectId(eventId, "Event ID");
  const values = validateScheduleInput(input);

  try {
    return await mongoose.connection.transaction(async (session) => {
      const settings = await FestivalSettings.findOne({ key: "default" })
        .session(session);
      if (!settings?.festivalStartDate || !settings?.festivalClock) {
        throw new ApiError(409, "Configure festival dates and clock before scheduling events");
      }
      const lockedSettings = await FestivalSettings.findOneAndUpdate(
        {
          _id: settings._id,
          festivalStartDate: settings.festivalStartDate,
          festivalEndDate: settings.festivalEndDate,
          festivalClock: settings.festivalClock,
        },
        { $inc: { registrationLockVersion: 1 } },
        {
          new: true,
          runValidators: true,
          session,
          timestamps: false,
        },
      );
      if (!lockedSettings) {
        throw new ApiError(409, "Festival schedule settings changed; reload and retry");
      }
      if (
        values.programDay < settings.festivalStartDate ||
        values.programDay > settings.festivalEndDate
      ) {
        throw new ApiError(400, "Program day must be one of the three festival dates");
      }

      const event = await Event.findById(eventId).session(session);
      if (!event) throw new ApiError(404, "Event not found");
      assertEventOwner(event, user);
      if (String(event.festival) !== String(settings.id)) {
        throw new ApiError(409, "Event does not belong to the configured festival");
      }
      if (event.status === "cancelled") {
        throw new ApiError(409, "Cancelled events cannot be scheduled");
      }
      if (event.attendanceState !== "not_open") {
        throw new ApiError(409, "Session allocation is locked after attendance opens");
      }
      if (event.scheduleVersion !== values.expectedVersion) {
        throw new ApiError(409, "Schedule changed; reload the event and try again");
      }

      const eventLock = await Event.updateOne(
        {
          _id: event._id,
          createdBy: user.id,
          scheduleVersion: values.expectedVersion,
          status: event.status,
        },
        { $inc: { registrationLockVersion: 1 } },
        { session, timestamps: false },
      );
      if (eventLock.matchedCount !== 1) {
        throw new ApiError(409, "Event changed; reload and retry the schedule update");
      }

      const confirmedEntries = await EventEntry.find({
        event: event._id,
        status: "confirmed",
      })
        .select("_id team teamName roster.participant")
        .session(session);
      const currentAssignments =
        event.format === "Competition"
          ? await EventJudgeAssignment.find({
              event: event._id,
              state: "active",
            })
              .select("_id judge")
              .session(session)
          : [];
      const currentJudgeIds = currentAssignments.map(({ judge }) =>
        String(judge),
      );
      if (
        event.format === "Competition" &&
        (currentAssignments.length !== 3 ||
          new Set(currentJudgeIds).size !== 3)
      ) {
        throw new ApiError(
          409,
          "Assign exactly three distinct judges before scheduling a competition",
        );
      }
      if (event.format === "Competition") {
        const validJudges = await User.find({
          _id: { $in: currentJudgeIds },
          role: "judge",
        })
          .select("_id")
          .session(session);
        if (validJudges.length !== 3) {
          throw new ApiError(
            409,
            "All assigned competition judges must have active judge accounts",
          );
        }
      }
      const participants = confirmedEntries.flatMap((entry) =>
        (entry.roster || []).map(({ participant }) => String(participant)),
      );
      const judges = currentJudgeIds;
      const lockedUserIds = [...new Set([...participants, ...judges])].sort();
      for (const userId of lockedUserIds) {
        const userLock = await User.updateOne(
          { _id: userId },
          { $inc: { registrationLockVersion: 1 } },
          { session, timestamps: false },
        );
        if (userLock.matchedCount !== 1) {
          throw new ApiError(409, "A participant or judge assignment is no longer valid");
        }
      }

      const wasScheduled = event.programState === "scheduled";
      const previousScheduleVersion = event.scheduleVersion;
      const oldVenueId = wasScheduled ? String(event.venueRef) : null;
      const venueIds = [...new Set([oldVenueId, values.venueId].filter(Boolean))].sort();
      const lockedVenues = new Map();
      for (const venueId of venueIds) {
        const venue = await Venue.findById(venueId)
          .select("+allocationLockVersion")
          .session(session);
        if (!venue) {
          throw new ApiError(
            venueId === values.venueId ? 404 : 409,
            venueId === values.venueId
              ? "Venue was not found"
              : "The current venue allocation is no longer available",
          );
        }
        const lockedVenue = await Venue.findOneAndUpdate(
          {
            _id: venue._id,
            allocationLockVersion: venue.allocationLockVersion || 0,
          },
          { $inc: { allocationLockVersion: 1 } },
          { new: true, runValidators: true, session },
        );
        if (!lockedVenue) {
          throw new ApiError(409, "Venue allocation changed concurrently; reload and retry");
        }
        lockedVenues.set(venueId, lockedVenue);
      }

      const venue = lockedVenues.get(values.venueId);
      if (venue.status !== "active") {
        throw new ApiError(409, "Only active venues can be allocated");
      }
      const requiredSeats =
        event.format === "Competition" ? event.capacity * 4 : event.capacity;
      if (venue.seatCount < requiredSeats) {
        throw new ApiError(
          409,
          `Venue capacity is insufficient; this ${event.format.toLowerCase()} requires ${requiredSeats} seats`,
        );
      }

      const candidate = {
        eventId: event._id,
        festival: event.festival,
        programDay: values.programDay,
        sessionStartsAt: values.sessionStartsAt,
        sessionEndsAt: values.sessionEndsAt,
      };
      const overlappingEvents = await findOverlappingScheduledEvents(
        candidate,
        session,
      );
      const scheduleConflicts = overlappingEvents
        .filter(({ venueRef }) => String(venueRef) === String(venue._id))
        .map((conflict) => ({
          type: "venue",
          conflictingEventId: String(conflict._id),
          conflictingEventCode: conflict.eventCode,
          programDay: conflict.programDay || values.programDay,
          sessionStartsAt: conflict.sessionStartsAt,
          sessionEndsAt: conflict.sessionEndsAt,
        }));
      const participantConflicts = await findParticipantScheduleConflicts(
        candidate,
        confirmedEntries.map((entry) => ({
          entryId: entry._id,
          participantIds: (entry.roster || []).map(({ participant }) => participant),
        })),
        session,
        overlappingEvents,
      );

      const assignedJudgeIds = [...new Set(judges)];
      const conflictingAssignments = assignedJudgeIds.length
        ? await EventJudgeAssignment.find({
            event: { $in: overlappingEvents.map(({ _id }) => _id) },
            judge: { $in: assignedJudgeIds },
            state: "active",
          })
            .select("event judge")
            .session(session)
        : [];
      const overlappingById = new Map(
        overlappingEvents.map((conflict) => [String(conflict._id), conflict]),
      );
      const judgeConflicts = [];
      for (const assignment of currentAssignments) {
        for (const conflictingAssignment of conflictingAssignments) {
          if (String(assignment.judge) !== String(conflictingAssignment.judge)) {
            continue;
          }
          const conflictingEvent = overlappingById.get(
            String(conflictingAssignment.event),
          );
          if (!conflictingEvent) continue;
          judgeConflicts.push({
            type: "judge",
            assignmentId: String(assignment._id),
            conflictingEventId: String(conflictingEvent._id),
            conflictingEventCode: conflictingEvent.eventCode,
            programDay: values.programDay,
            sessionStartsAt: conflictingEvent.sessionStartsAt,
            sessionEndsAt: conflictingEvent.sessionEndsAt,
          });
        }
      }

      scheduleConflicts.push(...participantConflicts, ...judgeConflicts);
      if (scheduleConflicts.length) {
        throw new ApiError(
          409,
          "This schedule conflicts with one or more overlapping sessions or commitments",
          scheduleConflicts,
        );
      }

      const nextVersion = event.scheduleVersion + 1;
      const updatedEvent = await Event.findOneAndUpdate(
        {
          _id: event._id,
          createdBy: user.id,
          scheduleVersion: values.expectedVersion,
        },
        {
          $set: {
            programState: "scheduled",
            venueRef: venue._id,
            venue: venue.name,
            programDay: values.programDay,
            sessionStartsAt: values.sessionStartsAt,
            sessionEndsAt: values.sessionEndsAt,
          },
          $inc: { scheduleVersion: 1 },
        },
        { new: true, runValidators: true, session },
      );
      if (!updatedEvent) {
        throw new ApiError(409, "Schedule changed; reload the event and try again");
      }

      const [allocation] = await EventSessionAllocation.create(
        [
          {
            event: event._id,
            eventCode: event.eventCode,
            version: nextVersion,
            venue: venue._id,
            venueCode: venue.code,
            venueName: venue.name,
            venueSeatCountSnapshot: venue.seatCount,
            eventFormat: event.format,
            eventCapacitySnapshot: event.capacity,
            programDay: values.programDay,
            sessionStartsAt: values.sessionStartsAt,
            sessionEndsAt: values.sessionEndsAt,
            timezone: "Asia/Karachi",
            changedBy: user.id,
            festivalAt: settings.festivalClock,
            previousVersion: values.expectedVersion || null,
          },
        ],
        { session },
      );

      const previousAllocationRecord =
        wasScheduled
          ? await EventSessionAllocation.findOne({
              event: event._id,
              version: previousScheduleVersion,
            }).session(session)
          : null;
      const previousAllocation =
        previousAllocationRecord ||
        (wasScheduled
          ? {
              version: previousScheduleVersion,
              venue: lockedVenues.get(oldVenueId)._id,
              venueCode: lockedVenues.get(oldVenueId).code,
              venueName: lockedVenues.get(oldVenueId).name,
              venueSeatCountSnapshot: lockedVenues.get(oldVenueId).seatCount,
              eventFormat: event.format,
              eventCapacitySnapshot: event.capacity,
              programDay: event.programDay,
              sessionStartsAt: event.sessionStartsAt,
              sessionEndsAt: event.sessionEndsAt,
              timezone: "Asia/Karachi",
            }
          : null);
      await AuditRecord.create(
        [
          {
            event: event._id,
            eventCode: event.eventCode,
            action: values.expectedVersion === 0
              ? "allocation_created"
              : "allocation_moved",
            actorType: "user",
            actor: user.id,
            festivalAt: settings.festivalClock,
            relatedModel: "EventSessionAllocation",
            relatedRecord: allocation._id,
            before: allocationSnapshot(previousAllocation),
            after: allocationSnapshot(allocation),
            idempotencyKey: `event-allocation:${String(event._id)}:${nextVersion}`,
          },
        ],
        { session },
      );

      const notices = confirmedEntries.flatMap((entry) =>
        (entry.roster || []).map(({ participant }) => ({
          recipient: participant,
          event: event._id,
          eventCode: event.eventCode,
          action: values.expectedVersion === 0 ? "event_allocated" : "event_rescheduled",
          entry: entry._id,
          ...(entry.team
            ? {
                team: entry.team,
                teamName: entry.teamName,
              }
            : {}),
          actor: user.id,
          dedupeKey: `event-allocation:${String(event._id)}:${nextVersion}:${String(participant)}`,
        })),
      );
      if (notices.length) await Notification.create(notices, { session });
      await waitlistService.settleWaitlistsInSession(session);

      return { event: updatedEvent, allocation };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "Schedule changed concurrently; reload and retry");
    }
    throw error;
  }
}

function allocationSnapshot(allocation) {
  if (!allocation) return null;
  return {
    version: allocation.version,
    venue: {
      id: String(allocation.venue),
      code: allocation.venueCode,
      name: allocation.venueName,
      seatCount: allocation.venueSeatCountSnapshot,
    },
    eventFormat: allocation.eventFormat,
    eventCapacity: allocation.eventCapacitySnapshot,
    programDay: allocation.programDay,
    sessionStartsAt: allocation.sessionStartsAt,
    sessionEndsAt: allocation.sessionEndsAt,
    timezone: allocation.timezone,
  };
}

function validateScheduleInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unknownFields = Object.keys(input).filter(
    (field) => !writableFields.includes(field),
  );
  if (unknownFields.length) {
    throw new ApiError(400, `Unsupported schedule fields: ${unknownFields.join(", ")}`);
  }
  for (const field of writableFields) {
    if (!Object.prototype.hasOwnProperty.call(input, field)) {
      throw new ApiError(400, `Schedule field ${field} is required`);
    }
  }
  assertObjectId(input.venueId, "Venue ID");
  if (!isDateOnly(input.programDay)) {
    throw new ApiError(400, "Program day must be a valid YYYY-MM-DD date");
  }
  if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 0) {
    throw new ApiError(400, "Expected schedule version must be a nonnegative whole number");
  }

  const sessionStartsAt = parseKarachiTime(input.programDay, input.startTime, "start");
  const sessionEndsAt = parseKarachiTime(input.programDay, input.endTime, "end");
  if (sessionEndsAt <= sessionStartsAt) {
    throw new ApiError(400, "Session end must be later than session start");
  }
  return {
    venueId: String(input.venueId),
    programDay: input.programDay,
    sessionStartsAt,
    sessionEndsAt,
    expectedVersion: input.expectedVersion,
  };
}

function parseKarachiTime(day, time, label) {
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new ApiError(400, `Session ${label} must use HH:mm Pakistan time`);
  }
  const value = new Date(`${day}T${time}:00+05:00`);
  if (
    !Number.isFinite(value.getTime()) ||
    !isKarachiSessionBoundary(value) ||
    !isSessionOnKarachiDay(value, day)
  ) {
    throw new ApiError(
      400,
      `Session ${label} must be on the hour or half-hour from 09:00 to 18:00 Pakistan time`,
    );
  }
  return value;
}

function assertObjectId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, `${label} is invalid`);
  }
}

function assertEventOwner(event, user) {
  const ownerId = event.createdBy?._id || event.createdBy;
  if (String(ownerId) !== user.id) {
    throw new ApiError(403, "You can only schedule events that you own");
  }
}

module.exports = {
  getCurrentAllocation,
  scheduleEvent,
};
