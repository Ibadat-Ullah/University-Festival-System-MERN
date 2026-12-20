const mongoose = require("mongoose");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const FestivalSettings = require("../models/FestivalSettings");
const Notification = require("../models/Notification");
const AuditRecord = require("../models/AuditRecord");
const Team = require("../models/Team");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const { findParticipantScheduleConflicts } = require("./scheduleConflictService");
const invoiceService = require("./invoiceService");

const maximumConfirmedEntries = 3;

async function lockFestivalClock(session) {
  if (!session?.inTransaction?.()) {
    throw new ApiError(409, "Waitlist settlement must run in a database transaction");
  }

  const settings = await FestivalSettings.findOne({}).session(session);
  if (!settings?.festivalClock) {
    throw new ApiError(409, "Festival clock is not configured");
  }

  const result = await FestivalSettings.updateOne(
    { _id: settings._id, festivalClock: settings.festivalClock },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (result.matchedCount !== 1) {
    throw new ApiError(409, "Festival clock changed; retry waitlist settlement");
  }
  return settings;
}

async function lockEvent(event, session, lockedEventIds) {
  const eventId = String(event._id);
  if (lockedEventIds.has(eventId)) return;

  const result = await Event.updateOne(
    {
      _id: event._id,
      eventCode: event.eventCode,
      status: "published",
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      capacity: event.capacity,
    },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (result.matchedCount !== 1) {
    throw new ApiError(409, "Event changed; retry waitlist settlement");
  }
  lockedEventIds.add(eventId);
}

async function lockEntrants(entry, session, lockedParticipantIds) {
  const participantIds = [
    ...new Set((entry.roster || []).map(({ participant }) => String(participant))),
  ].sort();
  for (const participantId of participantIds) {
    if (lockedParticipantIds.has(participantId)) continue;
    const result = await User.updateOne(
      { _id: participantId, role: "participant" },
      { $inc: { registrationLockVersion: 1 } },
      { session, timestamps: false },
    );
    if (result.matchedCount !== 1) {
      throw new ApiError(
        409,
        "A waitlisted entrant is no longer a registered participant",
      );
    }
    lockedParticipantIds.add(participantId);
  }
}

async function confirmedEntriesFor(participantId, session, confirmedCountCache) {
  const key = String(participantId);
  if (!confirmedCountCache.has(key)) {
    const count = await EventEntry.countDocuments({
      status: "confirmed",
      "roster.participant": participantId,
    }).session(session);
    confirmedCountCache.set(key, count);
  }
  return confirmedCountCache.get(key);
}

async function findEligibleEntry(
  event,
  session,
  lockedParticipantIds,
  confirmedCountCache,
) {
  const waitlistedEntries = await EventEntry.find({
    event: event._id,
    status: "waitlisted",
  })
    .sort({ priorityDivision: 1, submittedAt: 1, _id: 1 })
    .session(session);

  for (const entry of waitlistedEntries) {
    if (!entry.roster?.length) {
      throw new ApiError(409, "A waitlisted entry has no recorded entrants");
    }
    await lockEntrants(entry, session, lockedParticipantIds);

    let eligible = true;
    for (const { participant } of entry.roster) {
      if (
        (await confirmedEntriesFor(
          participant,
          session,
          confirmedCountCache,
        )) >= maximumConfirmedEntries
      ) {
        eligible = false;
        break;
      }
    }
    if (
      eligible &&
      (await findParticipantScheduleConflicts(
        event,
        [
          {
            entryId: entry._id,
            participantIds: entry.roster.map(({ participant }) => participant),
          },
        ],
        session,
      )).length
    ) {
      eligible = false;
    }
    if (eligible) return entry;
  }
  return null;
}

async function promoteEntry(
  entry,
  event,
  session,
  confirmedCountCache,
  festivalClock,
) {
  const previousSubmittedAt = entry.submittedAt?.getTime();
  const previousPriorityDivision = entry.priorityDivision;
  entry.status = "confirmed";
  entry.confirmedAt = festivalClock;
  await entry.save({ session });
  await invoiceService.createForConfirmedEntry(entry, event, session);

  if (
    entry.submittedAt?.getTime() !== previousSubmittedAt ||
    entry.priorityDivision !== previousPriorityDivision
  ) {
    throw new ApiError(409, "Waitlist promotion changed the original queue position");
  }

  let teamName;
  if (entry.team) {
    const team = await Team.findById(entry.team).session(session);
    if (!team || String(team.event) !== String(event._id)) {
      throw new ApiError(409, "The waitlisted competition team was not found");
    }
    teamName = team.name;
  }

  const notices = entry.roster.map(({ participant }) => ({
    recipient: participant,
    event: event._id,
    eventCode: entry.eventCode,
    action: "entry_promoted",
    entry: entry._id,
    ...(entry.team
      ? {
          team: entry.team,
          teamName,
        }
      : {}),
    dedupeKey: `event-entry:${String(entry._id)}:entry_promoted:${String(participant)}`,
  }));
  await Notification.create(notices, { session });
  await AuditRecord.create(
    [
      {
        event: event._id,
        eventCode: entry.eventCode,
        action: "waitlist_promoted",
        actorType: "system",
        actor: null,
        festivalAt: festivalClock,
        relatedModel: "EventEntry",
        relatedRecord: entry._id,
        before: { status: "waitlisted" },
        after: { status: "confirmed", confirmedAt: festivalClock },
        idempotencyKey: `waitlist-promoted:${String(entry._id)}:${festivalClock.toISOString()}`,
      },
    ],
    { session },
  );

  for (const { participant } of entry.roster) {
    const key = String(participant);
    confirmedCountCache.set(
      key,
      (confirmedCountCache.get(key) || 0) + 1,
    );
  }
}

async function settleWaitlistsInSession(session) {
  const settings = await lockFestivalClock(session);
  const openEvents = await Event.find({
    status: "published",
    startsAt: { $lte: settings.festivalClock },
    endsAt: { $gt: settings.festivalClock },
  })
    .sort({ feePkr: -1, eventCode: 1 })
    .session(session);

  const lockedEventIds = new Set();
  const lockedParticipantIds = new Set();
  const confirmedCountCache = new Map();
  const promotedEntryIds = [];

  while (true) {
    let nextPromotion = null;
    for (const event of openEvents) {
      await lockEvent(event, session, lockedEventIds);
      const confirmedPlaces = await EventEntry.countDocuments({
        event: event._id,
        status: "confirmed",
      }).session(session);
      if (confirmedPlaces >= event.capacity) continue;

      const eligibleEntry = await findEligibleEntry(
        event,
        session,
        lockedParticipantIds,
        confirmedCountCache,
      );
      if (eligibleEntry) {
        nextPromotion = { event, entry: eligibleEntry };
        break;
      }
    }

    if (!nextPromotion) break;
    await promoteEntry(
      nextPromotion.entry,
      nextPromotion.event,
      session,
      confirmedCountCache,
      settings.festivalClock,
    );
    promotedEntryIds.push(String(nextPromotion.entry._id));
  }

  return { promoted: promotedEntryIds.length, promotedEntryIds };
}

async function settleWaitlists(session) {
  if (session) return settleWaitlistsInSession(session);
  if (mongoose.connection.readyState !== 1) {
    throw new ApiError(503, "Database connection is unavailable");
  }
  return mongoose.connection.transaction(settleWaitlistsInSession);
}

module.exports = {
  settleWaitlists,
  settleWaitlistsInSession,
};
