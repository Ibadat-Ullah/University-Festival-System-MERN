const mongoose = require("mongoose");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const FestivalSettings = require("../models/FestivalSettings");
const Notification = require("../models/Notification");
const Team = require("../models/Team");
const TeamInvitation = require("../models/TeamInvitation");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const waitlistService = require("./waitlistService");
const { findParticipantScheduleConflicts } = require("./scheduleConflictService");
const invoiceService = require("./invoiceService");

const activeStatuses = ["confirmed", "waitlisted"];
const maximumConfirmedEntries = 3;

function assertParticipant(user) {
  if (!user || user.role !== "participant") {
    throw new ApiError(403, "Only registered participants can enter events");
  }
}

function assertBodyKeys(body, allowedKeys) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpectedKey = Object.keys(body).find((key) => !allowedKeys.includes(key));
  if (unexpectedKey) throw new ApiError(400, `Unexpected field: ${unexpectedKey}`);
}

function assertId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, `${label} is invalid`);
  }
}

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

async function loadOpenEvent(eventId, session) {
  const event = await Event.findById(eventId).session(session);
  if (!event) throw new ApiError(404, "Event was not found");
  if (event.status !== "published") {
    throw new ApiError(409, "Event registration is not open");
  }

  const settings = await FestivalSettings.findOne({}).session(session);
  if (!settings?.festivalClock) {
    throw new ApiError(409, "Festival clock is not configured");
  }
  if (
    settings.festivalClock < event.startsAt ||
    settings.festivalClock >= event.endsAt
  ) {
    throw new ApiError(409, "Event registration is not open");
  }
  return { event, settings };
}

async function acquireRegistrationLocks(event, settings, participantIds, session) {
  const settingsResult = await FestivalSettings.updateOne(
    { _id: settings._id, festivalClock: settings.festivalClock },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (settingsResult.matchedCount !== 1) {
    throw new ApiError(409, "Festival clock changed; retry event registration");
  }

  const eventResult = await Event.updateOne(
    {
      _id: event._id,
      eventCode: event.eventCode,
      format: event.format,
      status: "published",
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      capacity: event.capacity,
    },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (eventResult.matchedCount !== 1) {
    throw new ApiError(409, "Event changed; retry event registration");
  }

  const orderedIds = [...new Set(participantIds.map(String))].sort();
  for (const participantId of orderedIds) {
    const userResult = await User.updateOne(
      { _id: participantId, role: "participant" },
      { $inc: { registrationLockVersion: 1 } },
      { session, timestamps: false },
    );
    if (userResult.matchedCount !== 1) {
      throw new ApiError(409, "Every entrant must be a registered participant");
    }
  }
}

async function getEntrant(event, input, user, session) {
  if (event.format === "Workshop") {
    assertBodyKeys(input, []);
    const participant = await User.findById(user._id).session(session);
    if (!participant || participant.role !== "participant") {
      throw new ApiError(403, "Only registered participants can enter events");
    }
    return {
      entrantType: "individual",
      participantIds: [participant._id],
      roster: [
        {
          participant: participant._id,
          name: participant.name,
          email: participant.email,
          university: participant.university,
          academicDivision: participant.academicDivision,
        },
      ],
      team: null,
      captain: null,
      captainSnapshot: null,
      priorityDivision: participant.academicDivision,
    };
  }

  if (event.format !== "Competition") {
    throw new ApiError(409, "This event format does not accept registrations");
  }
  assertBodyKeys(input, ["teamId"]);
  assertId(input.teamId, "Team ID");

  const team = await Team.findById(input.teamId).session(session);
  if (!team || !sameId(team.event, event._id) || team.eventCode !== event.eventCode) {
    throw new ApiError(404, "Team was not found for this competition");
  }
  if (!sameId(team.captain, user._id)) {
    throw new ApiError(403, "Only the team captain can submit a competition entry");
  }
  if (team.rosterLocked) {
    throw new ApiError(409, "The team roster is already locked by an active entry");
  }
  if (!Array.isArray(team.members) || team.members.length < 2 || team.members.length > 4) {
    throw new ApiError(400, "Competition entries require two to four accepted members");
  }
  const participantIds = team.members.map(({ participant }) => participant);
  if (new Set(participantIds.map(String)).size !== participantIds.length) {
    throw new ApiError(409, "The accepted team roster contains duplicate members");
  }
  const registeredMembers = await User.countDocuments({
    _id: { $in: participantIds },
    role: "participant",
  }).session(session);
  if (registeredMembers !== participantIds.length) {
    throw new ApiError(409, "Every team member must be a registered participant");
  }

  const captainMember = team.members.find((member) =>
    sameId(member.participant, team.captain),
  );
  if (!captainMember) {
    throw new ApiError(409, "The team captain must be an accepted member");
  }

  return {
    entrantType: "team",
    participantIds,
    roster: team.members.map((member) => ({
      participant: member.participant,
      name: member.name,
      email: member.email,
      university: member.university,
      academicDivision: member.academicDivision,
    })),
    team: team._id,
    teamName: team.name,
    captain: team.captain,
    captainSnapshot: {
      participant: captainMember.participant,
      name: captainMember.name,
      email: captainMember.email,
      university: captainMember.university,
      academicDivision: captainMember.academicDivision,
    },
    priorityDivision: captainMember.academicDivision,
  };
}

async function assertNoActiveEntry(eventId, entrant, session) {
  const conditions = [
    { "roster.participant": { $in: entrant.participantIds } },
  ];
  if (entrant.team) conditions.push({ team: entrant.team });

  const existingEntry = await EventEntry.findOne({
    event: eventId,
    status: { $in: activeStatuses },
    $or: conditions,
  }).session(session);
  if (existingEntry) {
    throw new ApiError(409, "An entrant already has an active entry for this event");
  }
}

async function confirmedCountFor(participantId, session) {
  return EventEntry.countDocuments({
    status: "confirmed",
    "roster.participant": participantId,
  }).session(session);
}

async function expireTeamInvitations(team, event, actor, session) {
  const invitations = await TeamInvitation.find({
    team: team._id,
    status: "pending",
  }).session(session);
  const notices = [];
  const resolvedAt = new Date();

  for (const invitation of invitations) {
    const expired = await TeamInvitation.findOneAndUpdate(
      { _id: invitation._id, status: "pending" },
      { $set: { status: "expired", resolvedAt, resolvedBy: null } },
      { new: true, runValidators: true, session },
    );
    if (!expired) continue;
    notices.push({
      recipient: invitation.recipient,
      event: event._id,
      eventCode: event.eventCode,
      action: "invitation_expired",
      team: team._id,
      teamName: team.name,
      invitation: invitation._id,
      actor,
      dedupeKey: `team-invitation:${String(invitation._id)}:invitation_expired`,
    });
  }
  if (notices.length) await Notification.create(notices, { session });
}

async function registerEntry(eventId, input, user) {
  assertParticipant(user);
  assertId(eventId, "Event ID");

  return mongoose.connection.transaction(async (session) => {
    const { event, settings } = await loadOpenEvent(eventId, session);
    const entrant = await getEntrant(event, input, user, session);
    await acquireRegistrationLocks(
      event,
      settings,
      entrant.participantIds,
      session,
    );
    await waitlistService.settleWaitlistsInSession(session);
    await assertNoActiveEntry(event._id, entrant, session);

    const confirmedPlaces = await EventEntry.countDocuments({
      event: event._id,
      status: "confirmed",
    }).session(session);
    const hasScheduleConflict =
      (await findParticipantScheduleConflicts(
        event,
        [{ participantIds: entrant.participantIds }],
        session,
      )).length > 0;
    const status =
      confirmedPlaces < event.capacity && !hasScheduleConflict
        ? "confirmed"
        : "waitlisted";
    if (status === "confirmed") {
      for (const participantId of entrant.participantIds) {
        const existingConfirmedEntries = await confirmedCountFor(
          participantId,
          session,
        );
        if (existingConfirmedEntries >= maximumConfirmedEntries) {
          throw new ApiError(
            409,
            "Every entrant must have fewer than three confirmed festival entries",
          );
        }
      }
    }

    const now = new Date();
    const entry = new EventEntry({
      event: event._id,
      eventCode: event.eventCode,
      eventFormat: event.format,
      entrantType: entrant.entrantType,
      team: entrant.team,
      teamName: entrant.teamName,
      captain: entrant.captain,
      captainSnapshot: entrant.captainSnapshot,
      roster: entrant.roster,
      priorityDivision: entrant.priorityDivision,
      submittedAt: now,
      status,
      confirmedAt: status === "confirmed" ? settings.festivalClock : null,
    });
    await entry.save({ session });
    if (status === "confirmed") {
      await invoiceService.createForConfirmedEntry(entry, event, session);
    }

    if (entrant.team) {
      const team = await Team.findById(entrant.team).session(session);
      if (!team) throw new ApiError(409, "Competition team disappeared during submission");
      await expireTeamInvitations(team, event, entrant.captain, session);
    }

    const notices = entrant.roster.map((member) => ({
      recipient: member.participant,
      event: event._id,
      eventCode: event.eventCode,
      action: status === "confirmed" ? "entry_confirmed" : "entry_waitlisted",
      entry: entry._id,
      ...(entrant.team ? { team: entrant.team, teamName: entrant.teamName } : {}),
      dedupeKey: `event-entry:${entry.id}:${status}:${String(member.participant)}`,
    }));
    await Notification.create(notices, { session });
    return entry;
  });
}

module.exports = { registerEntry };
