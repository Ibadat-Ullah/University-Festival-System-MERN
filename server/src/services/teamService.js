const mongoose = require("mongoose");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const FestivalSettings = require("../models/FestivalSettings");
const Notification = require("../models/Notification");
const Team = require("../models/Team");
const TeamInvitation = require("../models/TeamInvitation");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");

const activeEntryStatuses = ["confirmed", "waitlisted"];
const invitationStatuses = ["pending", "accepted", "declined", "revoked", "expired"];
const maximumTeamSize = 4;

function assertParticipant(user) {
  if (!user || user.role !== "participant") {
    throw new ApiError(403, "Only participants can manage competition teams");
  }
}

function assertObjectKeys(value, allowedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpectedKey = Object.keys(value).find((key) => !allowedKeys.includes(key));
  if (unexpectedKey) {
    throw new ApiError(400, `Unexpected field: ${unexpectedKey}`);
  }
}

function assertId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, `${label} is invalid`);
  }
}

function idOf(value) {
  return String(value?._id ?? value);
}

function sameId(left, right) {
  return idOf(left) === idOf(right);
}

function participantSnapshot(user) {
  return {
    participant: user._id,
    name: user.name,
    email: user.email,
    university: user.university,
    academicDivision: user.academicDivision,
  };
}

async function transaction(work) {
  return mongoose.connection.transaction(work);
}

async function loadEventAndSettings(eventId, session) {
  const event = await Event.findById(eventId).session(session);
  const settings = await FestivalSettings.findOne({}).session(session);
  if (!event) throw new ApiError(404, "Competition was not found");
  if (event.format !== "Competition") {
    throw new ApiError(409, "Teams can only be managed for competitions");
  }
  if (!settings?.festivalClock) {
    throw new ApiError(409, "Festival clock is not configured");
  }
  return { event, settings };
}

function isRegistrationOpen(event, settings) {
  return (
    event.status === "published" &&
    settings.festivalClock >= event.startsAt &&
    settings.festivalClock < event.endsAt
  );
}

async function requireOpenCompetition(eventId, session) {
  const { event, settings } = await loadEventAndSettings(eventId, session);
  if (!isRegistrationOpen(event, settings)) {
    throw new ApiError(409, "Competition registration is not open");
  }
  return event;
}

async function requireEditableTeam(team, session) {
  const event = await requireOpenCompetition(team.event, session);
  if (team.rosterLocked) {
    throw new ApiError(409, "The team roster is locked by an active entry");
  }
  const activeEntry = await EventEntry.findOne({
    team: team._id,
    status: { $in: activeEntryStatuses },
  }).session(session);
  if (activeEntry) {
    throw new ApiError(409, "The team roster is locked by an active entry");
  }
  return event;
}

async function lockOpenCompetition(event, session) {
  const settings = await FestivalSettings.findOne({}).session(session);
  if (!settings?.festivalClock || !isRegistrationOpen(event, settings)) {
    throw new ApiError(409, "Competition registration is not open");
  }
  const result = await Event.updateOne(
    {
      _id: event._id,
      status: "published",
      startsAt: { $lte: settings.festivalClock },
      endsAt: { $gt: settings.festivalClock },
    },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (result.matchedCount !== 1) {
    throw new ApiError(409, "Competition changed; reload and retry");
  }
}

async function requireTeam(teamId, session) {
  const team = await Team.findById(teamId).session(session);
  if (!team) throw new ApiError(404, "Team was not found");
  return team;
}

function requireCaptain(team, user) {
  if (!sameId(team.captain, user._id)) {
    throw new ApiError(403, "Only the team captain can perform this action");
  }
}

function requireMember(team, user) {
  if (!team.members.some((member) => sameId(member.participant, user._id))) {
    throw new ApiError(403, "Only accepted team members can view or change this team");
  }
}

async function assertNoCompetitionMembership(eventId, participantId, excludedTeamId, session) {
  const teamQuery = {
    event: eventId,
    "members.participant": participantId,
  };
  if (excludedTeamId) teamQuery._id = { $ne: excludedTeamId };
  const team = await Team.exists(teamQuery).session(session);
  const entry = await EventEntry.exists({
    event: eventId,
    status: { $in: activeEntryStatuses },
    "roster.participant": participantId,
  }).session(session);
  if (team || entry) {
    throw new ApiError(
      409,
      "This participant already belongs to an active team or entry for this competition",
    );
  }
}

function notification({
  recipient,
  event,
  action,
  team,
  invitation,
  actor,
}) {
  return {
    recipient,
    event: event._id,
    eventCode: event.eventCode,
    action,
    team: team._id,
    teamName: team.name,
    invitation: invitation._id,
    actor: actor || null,
    dedupeKey: `team-invitation:${idOf(invitation)}:${action}`,
  };
}

async function createNotifications(notices, session) {
  if (notices.length) await Notification.create(notices, { session });
}

async function expirePendingInvitations(eventId, recipientId, actor, session) {
  const invitations = await TeamInvitation.find({
    event: eventId,
    recipient: recipientId,
    status: "pending",
  }).session(session);
  const notices = [];
  const resolvedAt = new Date();

  for (const invitation of invitations) {
    const updatedInvitation = await TeamInvitation.findOneAndUpdate(
      { _id: invitation._id, status: "pending" },
      { $set: { status: "expired", resolvedAt, resolvedBy: null } },
      { new: true, runValidators: true, session },
    );
    if (!updatedInvitation) continue;

    notices.push(
      notification({
        recipient: invitation.recipient,
        event: { _id: invitation.event, eventCode: invitation.eventCode },
        action: "invitation_expired",
        team: { _id: invitation.team, name: invitation.teamName },
        invitation,
        actor,
      }),
    );
  }
  await createNotifications(notices, session);
}

async function expirePendingTeamInvitations(team, event, actor, session) {
  const invitations = await TeamInvitation.find({
    team: team._id,
    status: "pending",
  }).session(session);
  const resolvedAt = new Date();
  const notices = [];

  for (const invitation of invitations) {
    const expired = await TeamInvitation.findOneAndUpdate(
      { _id: invitation._id, status: "pending" },
      { $set: { status: "expired", resolvedAt, resolvedBy: null } },
      { new: true, runValidators: true, session },
    );
    if (!expired) continue;
    notices.push(
      notification({
        recipient: invitation.recipient,
        event,
        action: "invitation_expired",
        team,
        invitation: expired,
        actor,
      }),
    );
  }
  await createNotifications(notices, session);
}

async function expireClosedInvitation(invitation, team, session) {
  const { event, settings } = await loadEventAndSettings(invitation.event, session);
  if (isRegistrationOpen(event, settings)) return false;

  const resolvedAt = new Date();
  const expired = await TeamInvitation.findOneAndUpdate(
    { _id: invitation._id, status: "pending" },
    { $set: { status: "expired", resolvedAt, resolvedBy: null } },
    { new: true, runValidators: true, session },
  );
  if (expired) {
    await createNotifications(
      [
        notification({
          recipient: invitation.recipient,
          event,
          action: "invitation_expired",
          team,
          invitation,
        }),
      ],
      session,
    );
  }
  return true;
}

function pagination(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

async function listMyTeams(query, user) {
  assertParticipant(user);
  const filter = { "members.participant": user._id };
  const pageInfo = pagination(query);
  const [teams, total] = await Promise.all([
    Team.find(filter)
      .sort({ updatedAt: -1 })
      .skip(pageInfo.skip)
      .limit(pageInfo.limit),
    Team.countDocuments(filter),
  ]);
  return {
    teams,
    pagination: {
      page: pageInfo.page,
      limit: pageInfo.limit,
      total,
      pages: Math.ceil(total / pageInfo.limit),
    },
  };
}

async function createTeam(input, user) {
  assertParticipant(user);
  assertObjectKeys(input, ["eventId", "name"]);
  assertId(input.eventId, "Competition ID");
  if (typeof input.name !== "string" || input.name.trim().length < 2 || input.name.trim().length > 80) {
    throw new ApiError(400, "Team name must be between 2 and 80 characters");
  }

  return transaction(async (session) => {
    const event = await requireOpenCompetition(input.eventId, session);
    await assertNoCompetitionMembership(event._id, user._id, null, session);

    const team = new Team({
      event: event._id,
      eventCode: event.eventCode,
      name: input.name.trim(),
      captain: user._id,
      members: [participantSnapshot(user)],
    });
    await team.save({ session });
    await expirePendingInvitations(event._id, user._id, user._id, session);
    return team;
  });
}

async function getTeam(teamId, user) {
  assertParticipant(user);
  assertId(teamId, "Team ID");
  const team = await Team.findById(teamId);
  if (!team) throw new ApiError(404, "Team was not found");
  requireMember(team, user);
  return team;
}

async function inviteMember(teamId, input, user) {
  assertParticipant(user);
  assertId(teamId, "Team ID");
  assertObjectKeys(input, ["email"]);
  if (typeof input.email !== "string") {
    throw new ApiError(400, "A participant email address is required");
  }
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new ApiError(400, "Enter a valid participant email address");
  }

  return transaction(async (session) => {
    const team = await requireTeam(teamId, session);
    requireCaptain(team, user);
    const event = await requireEditableTeam(team, session);
    await lockOpenCompetition(event, session);
    if (team.members.length >= maximumTeamSize) {
      throw new ApiError(409, "The team already has the maximum of four members");
    }

    const recipient = await User.findOne({ email }).session(session);
    if (!recipient || recipient.role !== "participant") {
      throw new ApiError(404, "A registered participant with that email was not found");
    }
    if (sameId(recipient._id, user._id)) {
      throw new ApiError(400, "A captain cannot invite themselves");
    }
    await assertNoCompetitionMembership(event._id, recipient._id, team._id, session);
    const alreadyOnTeam = team.members.some((member) =>
      sameId(member.participant, recipient._id),
    );
    if (alreadyOnTeam) {
      throw new ApiError(409, "This participant is already a member of the team");
    }
    if (
      await TeamInvitation.exists({
        team: team._id,
        recipient: recipient._id,
        status: "pending",
      }).session(session)
    ) {
      throw new ApiError(409, "A pending invitation already exists for this participant");
    }

    const invitation = new TeamInvitation({
      team: team._id,
      event: event._id,
      eventCode: event.eventCode,
      teamName: team.name,
      sender: user._id,
      senderName: user.name,
      senderEmail: user.email,
      recipient: recipient._id,
      recipientName: recipient.name,
      recipientEmail: recipient.email,
    });
    await invitation.save({ session });
    await createNotifications(
      [
        notification({
          recipient: recipient._id,
          event,
          action: "invitation_received",
          team,
          invitation,
          actor: user._id,
        }),
      ],
      session,
    );
    return invitation;
  });
}

async function listMyInvitations(query, user) {
  assertParticipant(user);
  const direction = query.direction || "all";
  if (!["all", "received", "sent"].includes(direction)) {
    throw new ApiError(400, "Direction must be all, received, or sent");
  }
  const status = query.status;
  if (status && !invitationStatuses.includes(status)) {
    throw new ApiError(400, "Invitation status is invalid");
  }

  const filter = {};
  if (direction === "received") filter.recipient = user._id;
  else if (direction === "sent") filter.sender = user._id;
  else filter.$or = [{ recipient: user._id }, { sender: user._id }];
  if (status) filter.status = status;
  const pageInfo = pagination(query);
  const [invitations, total] = await Promise.all([
    TeamInvitation.find(filter)
      .sort({ createdAt: -1 })
      .skip(pageInfo.skip)
      .limit(pageInfo.limit),
    TeamInvitation.countDocuments(filter),
  ]);
  return {
    invitations,
    pagination: {
      page: pageInfo.page,
      limit: pageInfo.limit,
      total,
      pages: Math.ceil(total / pageInfo.limit),
    },
  };
}

async function acceptInvitation(invitationId, user) {
  assertParticipant(user);
  assertId(invitationId, "Invitation ID");

  const result = await transaction(async (session) => {
    const invitation = await TeamInvitation.findById(invitationId).session(session);
    if (!invitation) throw new ApiError(404, "Invitation was not found");
    if (!sameId(invitation.recipient, user._id)) {
      throw new ApiError(403, "Only the invited participant can accept this invitation");
    }
    if (invitation.status !== "pending") {
      throw new ApiError(409, "This invitation is no longer pending");
    }

    const team = await requireTeam(invitation.team, session);
    if (!sameId(team.event, invitation.event)) {
      throw new ApiError(409, "Invitation and team competition do not match");
    }
    const { event, settings } = await loadEventAndSettings(invitation.event, session);
    if (!isRegistrationOpen(event, settings)) {
      await expireClosedInvitation(invitation, team, session);
      return { expired: true };
    }
    if (team.rosterLocked) {
      throw new ApiError(409, "The team roster is locked by an active entry");
    }
    const activeEntry = await EventEntry.findOne({
      team: team._id,
      status: { $in: activeEntryStatuses },
    }).session(session);
    if (activeEntry) {
      throw new ApiError(409, "The team roster is locked by an active entry");
    }
    if (team.members.length >= maximumTeamSize) {
      throw new ApiError(409, "The team already has the maximum of four members");
    }
    await assertNoCompetitionMembership(event._id, user._id, team._id, session);
    if (team.members.some((member) => sameId(member.participant, user._id))) {
      throw new ApiError(409, "This participant is already a member of the team");
    }

    const resolvedAt = new Date();
    const accepted = await TeamInvitation.findOneAndUpdate(
      { _id: invitation._id, recipient: user._id, status: "pending" },
      {
        $set: {
          status: "accepted",
          resolvedAt,
          resolvedBy: user._id,
        },
      },
      { new: true, runValidators: true, session },
    );
    if (!accepted) throw new ApiError(409, "This invitation is no longer pending");

    team.members.push(participantSnapshot(user));
    await team.save({ session });
    await expirePendingInvitations(event._id, user._id, user._id, session);
    if (team.members.length === maximumTeamSize) {
      await expirePendingTeamInvitations(team, event, user._id, session);
    }
    await createNotifications(
      [
        notification({
          recipient: team.captain,
          event,
          action: "invitation_accepted",
          team,
          invitation: accepted,
          actor: user._id,
        }),
      ],
      session,
    );
    return { expired: false, team };
  });
  if (result.expired) {
    throw new ApiError(409, "Competition registration is closed; the invitation expired");
  }
  return result.team;
}

async function declineInvitation(invitationId, user) {
  assertParticipant(user);
  assertId(invitationId, "Invitation ID");

  const result = await transaction(async (session) => {
    const invitation = await TeamInvitation.findById(invitationId).session(session);
    if (!invitation) throw new ApiError(404, "Invitation was not found");
    if (!sameId(invitation.recipient, user._id)) {
      throw new ApiError(403, "Only the invited participant can decline this invitation");
    }
    if (invitation.status !== "pending") {
      throw new ApiError(409, "This invitation is no longer pending");
    }

    const team = await requireTeam(invitation.team, session);
    if (!sameId(team.event, invitation.event)) {
      throw new ApiError(409, "Invitation and team competition do not match");
    }
    const { event, settings } = await loadEventAndSettings(invitation.event, session);
    if (!isRegistrationOpen(event, settings)) {
      await expireClosedInvitation(invitation, team, session);
      return { expired: true };
    }
    const resolved = await TeamInvitation.findOneAndUpdate(
      {
        _id: invitation._id,
        status: "pending",
        recipient: user._id,
      },
      {
        $set: {
          status: "declined",
          resolvedAt: new Date(),
          resolvedBy: user._id,
        },
      },
      { new: true, runValidators: true, session },
    );
    if (!resolved) throw new ApiError(409, "This invitation is no longer pending");

    await createNotifications(
      [
        notification({
          recipient: team.captain,
          event,
          action: "invitation_declined",
          team,
          invitation: resolved,
          actor: user._id,
        }),
      ],
      session,
    );
    return { expired: false, invitation: resolved };
  });
  if (result.expired) {
    throw new ApiError(409, "Competition registration is closed; the invitation expired");
  }
  return result.invitation;
}

async function revokeInvitation(teamId, invitationId, user) {
  assertParticipant(user);
  assertId(teamId, "Team ID");
  assertId(invitationId, "Invitation ID");
  const result = await transaction(async (session) => {
    const team = await requireTeam(teamId, session);
    requireCaptain(team, user);
    const pending = await TeamInvitation.findOne({
      _id: invitationId,
      team: team._id,
      status: "pending",
    }).session(session);
    if (!pending) throw new ApiError(404, "Pending invitation was not found");
    if (!sameId(pending.event, team.event)) {
      throw new ApiError(409, "Invitation and team competition do not match");
    }
    const { event, settings } = await loadEventAndSettings(team.event, session);
    if (!isRegistrationOpen(event, settings)) {
      await expireClosedInvitation(pending, team, session);
      return { expired: true };
    }
    return {
      expired: false,
      invitation: await resolveInvitationInSession(pending, team, event, user, session),
    };
  });
  if (result.expired) {
    throw new ApiError(409, "Competition registration is closed; the invitation expired");
  }
  return result.invitation;
}

async function resolveInvitationInSession(invitation, team, event, user, session) {
  const resolved = await TeamInvitation.findOneAndUpdate(
    {
      _id: invitation._id,
      team: team._id,
      status: "pending",
    },
    {
      $set: {
        status: "revoked",
        resolvedAt: new Date(),
        resolvedBy: user._id,
      },
    },
    { new: true, runValidators: true, session },
  );
  if (!resolved) throw new ApiError(409, "This invitation is no longer pending");
  await createNotifications(
    [
      notification({
        recipient: invitation.recipient,
        event,
        action: "invitation_revoked",
        team,
        invitation: resolved,
        actor: user._id,
      }),
    ],
    session,
  );
  return resolved;
}

async function transferCaptaincy(teamId, input, user) {
  assertParticipant(user);
  assertId(teamId, "Team ID");
  assertObjectKeys(input, ["participantId"]);
  assertId(input.participantId, "New captain ID");

  return transaction(async (session) => {
    const team = await requireTeam(teamId, session);
    requireCaptain(team, user);
    await requireEditableTeam(team, session);
    const newCaptain = team.members.find((member) =>
      sameId(member.participant, input.participantId),
    );
    if (!newCaptain) {
      throw new ApiError(400, "The new captain must be an accepted team member");
    }
    if (sameId(team.captain, newCaptain.participant)) {
      throw new ApiError(400, "The selected participant is already the team captain");
    }
    team.captain = newCaptain.participant;
    await team.save({ session });
    return team;
  });
}

async function leaveTeam(teamId, user) {
  assertParticipant(user);
  assertId(teamId, "Team ID");

  return transaction(async (session) => {
    const team = await requireTeam(teamId, session);
    await requireEditableTeam(team, session);
    requireMember(team, user);
    if (sameId(team.captain, user._id)) {
      throw new ApiError(409, "Transfer captaincy before leaving the team");
    }
    team.members = team.members.filter(
      (member) => !sameId(member.participant, user._id),
    );
    await team.save({ session });
    return team;
  });
}

module.exports = {
  acceptInvitation,
  createTeam,
  declineInvitation,
  getTeam,
  inviteMember,
  leaveTeam,
  listMyInvitations,
  listMyTeams,
  revokeInvitation,
  transferCaptaincy,
};
