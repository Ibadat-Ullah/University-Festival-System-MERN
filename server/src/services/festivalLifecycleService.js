const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const FestivalSettings = require("../models/FestivalSettings");
const Notification = require("../models/Notification");
const Team = require("../models/Team");
const TeamInvitation = require("../models/TeamInvitation");
const AuditRecord = require("../models/AuditRecord");
const ApiError = require("../utils/ApiError");
const { settleWaitlistsInSession } = require("./waitlistService");

async function advanceFestivalClock(previousClock, nextClock, userId, session) {
  if (!session?.inTransaction?.()) {
    throw new ApiError(409, "Festival clock lifecycle must run in a database transaction");
  }

  const settings = await FestivalSettings.findOne({}).session(session);
  if (
    !settings?.festivalClock ||
    settings.festivalClock.getTime() !== previousClock.getTime()
  ) {
    throw new ApiError(409, "Festival clock changed concurrently; reload and retry");
  }

  const closingEvents = await Event.find({
    festival: settings._id,
    status: "published",
    endsAt: { $gt: previousClock, $lte: nextClock },
  })
    .sort({ endsAt: 1, eventCode: 1 })
    .session(session);

  const boundaries = [
    ...new Map(
      closingEvents.map((event) => [event.endsAt.getTime(), event.endsAt]),
    ).values(),
  ].sort((left, right) => left - right);

  let currentClock = previousClock;
  for (const boundary of boundaries) {
    await setClock(settings._id, currentClock, boundary, userId, session);
    currentClock = boundary;

    const closingAtBoundary = closingEvents.filter(
      (event) => event.endsAt.getTime() === boundary.getTime(),
    );
    for (const event of closingAtBoundary) {
      await expireInvitations(event, boundary, session);
      await expireWaitlistedEntries(event, boundary, session);
    }

    await settleWaitlistsInSession(session);
  }

  if (currentClock.getTime() !== nextClock.getTime()) {
    await setClock(settings._id, currentClock, nextClock, userId, session);
  }

  return FestivalSettings.findById(settings._id).session(session);
}

async function setClock(settingsId, previousClock, nextClock, userId, session) {
  const updated = await FestivalSettings.findOneAndUpdate(
    { _id: settingsId, festivalClock: previousClock },
    {
      $set: { festivalClock: nextClock, updatedBy: userId },
    },
    {
      new: true,
      runValidators: true,
      session,
      timestamps: false,
    },
  );
  if (!updated) {
    throw new ApiError(409, "Festival clock changed concurrently; reload and retry");
  }
}

async function expireInvitations(event, boundary, session) {
  const pendingInvitations = await TeamInvitation.find({
    event: event._id,
    status: "pending",
  }).session(session);
  const notices = [];
  const expiredInvitations = [];

  for (const invitation of pendingInvitations) {
    const expired = await TeamInvitation.findOneAndUpdate(
      { _id: invitation._id, event: event._id, status: "pending" },
      {
        $set: {
          status: "expired",
          resolvedAt: boundary,
          resolvedBy: null,
        },
      },
      { new: true, runValidators: true, session },
    );
    if (!expired) continue;
    expiredInvitations.push(expired);

    notices.push({
      recipient: invitation.recipient,
      event: event._id,
      eventCode: event.eventCode,
      action: "invitation_expired",
      team: invitation.team,
      teamName: invitation.teamName,
      invitation: invitation._id,
      createdAt: boundary,
      updatedAt: boundary,
      dedupeKey: `team-invitation:${String(invitation._id)}:invitation_expired`,
    });
  }

  if (notices.length) await Notification.create(notices, { session });
  for (const invitation of expiredInvitations) {
    await AuditRecord.create(
      [
        {
          event: event._id,
          eventCode: event.eventCode,
          action: "invitation_expired",
          actorType: "system",
          actor: null,
          festivalAt: boundary,
          relatedModel: "TeamInvitation",
          relatedRecord: invitation._id,
          before: { status: "pending" },
          after: { status: "expired", resolvedAt: boundary },
          idempotencyKey: `invitation-expired:${String(invitation._id)}`,
        },
      ],
      { session },
    );
  }
}

async function expireWaitlistedEntries(event, boundary, session) {
  const waitlistedEntries = await EventEntry.find({
    event: event._id,
    status: "waitlisted",
  }).session(session);

  for (const entry of waitlistedEntries) {
    let teamName;
    if (entry.team) {
      const team = await Team.findById(entry.team).session(session);
      if (!team) {
        throw new ApiError(409, "The waitlisted competition team was not found");
      }
      teamName = team.name;
    }

    entry.status = "expired";
    entry.expiredAt = boundary;
    await entry.save({ session });

    const notices = entry.roster.map(({ participant }) => ({
      recipient: participant,
      event: event._id,
      eventCode: entry.eventCode,
      action: "waitlist_expired",
      entry: entry._id,
      ...(entry.team
        ? {
            team: entry.team,
            teamName,
          }
        : {}),
      createdAt: boundary,
      updatedAt: boundary,
      dedupeKey: `event-entry:${String(entry._id)}:waitlist_expired:${String(participant)}`,
    }));
    await Notification.create(notices, { session });
    await AuditRecord.create(
      [
        {
          event: event._id,
          eventCode: entry.eventCode,
          action: "waitlist_expired",
          actorType: "system",
          actor: null,
          festivalAt: boundary,
          relatedModel: "EventEntry",
          relatedRecord: entry._id,
          before: { status: "waitlisted" },
          after: { status: "expired", expiredAt: boundary },
          idempotencyKey: `waitlist-expired:${String(entry._id)}`,
        },
      ],
      { session },
    );
  }
}

module.exports = { advanceFestivalClock };
