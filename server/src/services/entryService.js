const mongoose = require("mongoose");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const FestivalSettings = require("../models/FestivalSettings");
const Notification = require("../models/Notification");
const Team = require("../models/Team");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const entryQueryService = require("./entryQueryService");
const refundService = require("./refundService");

const activeStatuses = ["confirmed", "waitlisted"];

function assertId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, `${label} is invalid`);
  }
}

function idOf(value) {
  return String(value?._id ?? value);
}

async function acquireWithdrawalLocks(event, settings, participantIds, session) {
  const settingsResult = await FestivalSettings.updateOne(
    { _id: settings._id, festivalClock: settings.festivalClock },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (settingsResult.matchedCount !== 1) {
    throw new ApiError(409, "Festival clock changed; retry withdrawal");
  }

  const eventResult = await Event.updateOne(
    {
      _id: event._id,
      eventCode: event.eventCode,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      status: event.status,
    },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (eventResult.matchedCount !== 1) {
    throw new ApiError(409, "Event changed; retry withdrawal");
  }

  for (const participantId of [...new Set(participantIds.map(String))].sort()) {
    const result = await User.updateOne(
      { _id: participantId, role: "participant" },
      { $inc: { registrationLockVersion: 1 } },
      { session, timestamps: false },
    );
    if (result.matchedCount !== 1) {
      throw new ApiError(409, "An event entrant is no longer a registered participant");
    }
  }
}

function authorizeWithdrawal(entry, event, user, reason) {
  const isOwner =
    user.role === "organizer" && idOf(event.createdBy) === idOf(user._id);
  if (isOwner) {
    if (typeof reason !== "string" || !reason.trim()) {
      throw new ApiError(400, "Event owners must provide a withdrawal reason");
    }
    if (reason.trim().length > 500) {
      throw new ApiError(400, "Withdrawal reason cannot exceed 500 characters");
    }
    return { actor: user._id, reason: reason.trim() };
  }

  if (user.role !== "participant") {
    throw new ApiError(403, "You are not allowed to withdraw this entry");
  }
  const canWithdraw =
    entry.entrantType === "individual"
      ? idOf(entry.roster[0]?.participant) === idOf(user._id)
      : entry.entrantType === "team" &&
        idOf(entry.captain) === idOf(user._id);
  if (!canWithdraw) {
    throw new ApiError(403, "Only the entrant or recorded team captain can withdraw this entry");
  }
  if (reason !== undefined && typeof reason !== "string") {
    throw new ApiError(400, "Withdrawal reason must be text");
  }
  const normalizedReason = reason?.trim() || "";
  if (normalizedReason.length > 500) {
    throw new ApiError(400, "Withdrawal reason cannot exceed 500 characters");
  }
  return { actor: user._id, reason: normalizedReason };
}

async function withdrawEntry(entryId, input, user) {
  assertId(entryId, "Entry ID");
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpectedField = Object.keys(input).find((field) => field !== "reason");
  if (unexpectedField) throw new ApiError(400, `Unexpected field: ${unexpectedField}`);
  if (!user) throw new ApiError(401, "Authentication is required");

  return mongoose.connection.transaction(async (session) => {
    const entry = await EventEntry.findById(entryId).session(session);
    if (!entry) throw new ApiError(404, "Entry was not found");
    const event = await Event.findById(entry.event).session(session);
    if (!event) throw new ApiError(409, "The entry's event no longer exists");
    const authorization = authorizeWithdrawal(entry, event, user, input.reason);

    if (entry.status === "withdrawn") {
      const history = await refundService.getEntryRefundHistory(entry._id, session);
      const currentEntitlement = history?.entitlements.find(
        ({ state }) => state === "current",
      );
      return {
        entry,
        refund: currentEntitlement
          ? {
              source: currentEntitlement.source,
              verifiedAmountPkr: currentEntitlement.verifiedAmountPkr,
              entitlementPkr: currentEntitlement.entitlementPkr,
              refundedPkr: history.refundedPkr,
              remainingPkr: history.remainingPkr,
            }
          : null,
      };
    }
    if (!activeStatuses.includes(entry.status)) {
      throw new ApiError(409, "Only confirmed or waitlisted entries can be withdrawn");
    }

    const settings = await FestivalSettings.findOne({}).session(session);
    if (!settings?.festivalClock) {
      throw new ApiError(409, "Festival clock is not configured");
    }
    if (settings.festivalClock >= event.endsAt) {
      throw new ApiError(409, "Entries can only be withdrawn before registration closes");
    }

    await acquireWithdrawalLocks(
      event,
      settings,
      entry.roster.map(({ participant }) => participant),
      session,
    );

    const source = user.role === "organizer"
      ? "organizer_withdrawal"
      : "voluntary_withdrawal";
    const refund = await refundService.createWithdrawalRefund({
      entry,
      event,
      actor: authorization.actor,
      source,
      reason: authorization.reason,
      festivalAt: settings.festivalClock,
      session,
    });

    entry.status = "withdrawn";
    entry.withdrawal = {
      actor: authorization.actor,
      reason: authorization.reason,
      at: settings.festivalClock,
    };
    await entry.save({ session });

    const teamName = entry.team
      ? (await Team.findById(entry.team).session(session))?.name
      : undefined;
    const notices = entry.roster.map(({ participant }) => ({
      recipient: participant,
      event: event._id,
      eventCode: entry.eventCode,
      action: "entry_withdrawn",
      entry: entry._id,
      ...(entry.team ? { team: entry.team, teamName } : {}),
      actor: authorization.actor,
      reason: authorization.reason,
      createdAt: settings.festivalClock,
      updatedAt: settings.festivalClock,
      dedupeKey: `event-entry:${String(entry._id)}:entry_withdrawn:${String(participant)}`,
    }));
    await Notification.create(notices, { session });
    return {
      entry,
      refund: refund
        ? {
            source,
            verifiedAmountPkr: refund.entitlement.verifiedAmountSnapshotPkr,
            entitlementPkr: refund.entitlement.entitlementPkr,
            refundedPkr: refund.refundedPkr,
            remainingPkr: Math.max(
              0,
              refund.entitlement.entitlementPkr - refund.refundedPkr,
            ),
          }
        : null,
    };
  });
}

module.exports = {
  getMyEntries: entryQueryService.getMyEntries,
  getMyTimetable: entryQueryService.getMyTimetable,
  getOwnedEventEntries: entryQueryService.getOwnedEventEntries,
  getRegistrationSummary: entryQueryService.getRegistrationSummary,
  withdrawEntry,
};
