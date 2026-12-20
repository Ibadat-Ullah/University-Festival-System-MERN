const { createHash } = require("node:crypto");
const mongoose = require("mongoose");
const AuditRecord = require("../models/AuditRecord");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const EventJudgeAssignment = require("../models/EventJudgeAssignment");
const FestivalSettings = require("../models/FestivalSettings");
const Invoice = require("../models/Invoice");
const Notification = require("../models/Notification");
const PaymentSubmission = require("../models/PaymentSubmission");
const TeamInvitation = require("../models/TeamInvitation");
const ApiError = require("../utils/ApiError");
const waitlistService = require("./waitlistService");
const refundService = require("./refundService");

function idOf(value) {
  return String(value?._id ?? value);
}

function assertAdmin(user) {
  if (!user || user.role !== "admin") {
    throw new ApiError(403, "Only administrators can cancel events");
  }
}

function validateInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpected = Object.keys(input).find(
    (field) => !["reason", "idempotencyKey"].includes(field),
  );
  if (unexpected) throw new ApiError(400, `Unexpected field: ${unexpected}`);
  if (typeof input.reason !== "string" || input.reason.trim().length < 5) {
    throw new ApiError(400, "A cancellation reason of at least five characters is required");
  }
  if (input.reason.trim().length > 500) {
    throw new ApiError(400, "Cancellation reason cannot exceed 500 characters");
  }
  if (
    typeof input.idempotencyKey !== "string" ||
    input.idempotencyKey.trim().length < 8 ||
    input.idempotencyKey.trim().length > 128
  ) {
    throw new ApiError(400, "A valid cancellation idempotency key is required");
  }
  return {
    reason: input.reason.trim(),
    idempotencyKey: input.idempotencyKey.trim(),
  };
}

async function lockCancellationRecords(event, settings, session) {
  const settingsResult = await FestivalSettings.updateOne(
    { _id: settings._id, festivalClock: settings.festivalClock },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (settingsResult.matchedCount !== 1) {
    throw new ApiError(409, "Festival clock changed; retry event cancellation");
  }

  const eventResult = await Event.updateOne(
    {
      _id: event._id,
      status: "published",
      attendanceState: "not_open",
      scheduleVersion: event.scheduleVersion,
    },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (eventResult.matchedCount !== 1) {
    throw new ApiError(409, "Event or attendance state changed; reload and retry");
  }
}

async function revokeJudgeAssignments(event, actor, festivalAt, session) {
  const assignments = await EventJudgeAssignment.find({
    event: event._id,
    state: "active",
  }).session(session);
  for (const assignment of assignments) {
    const updated = await EventJudgeAssignment.findOneAndUpdate(
      { _id: assignment._id, state: "active" },
      {
        $set: {
          state: "revoked",
          revokedAt: festivalAt,
          revokedBy: actor,
        },
      },
      { new: true, runValidators: true, session },
    );
    if (!updated) {
      throw new ApiError(409, "A judge assignment changed during event cancellation");
    }
  }
  return assignments.length;
}

async function expireInvitations(event, actor, festivalAt, reason, session) {
  const invitations = await TeamInvitation.find({
    event: event._id,
    status: "pending",
  }).session(session);
  for (const invitation of invitations) {
    const expired = await TeamInvitation.findOneAndUpdate(
      { _id: invitation._id, status: "pending" },
      {
        $set: {
          status: "expired",
          resolvedAt: festivalAt,
          resolvedBy: null,
        },
      },
      { new: true, runValidators: true, session },
    );
    if (!expired) {
      throw new ApiError(409, "A team invitation changed during event cancellation");
    }
    await Notification.create(
      [
        {
          recipient: expired.recipient,
          event: event._id,
          eventCode: event.eventCode,
          action: "invitation_expired",
          team: expired.team,
          teamName: expired.teamName,
          invitation: expired._id,
          actor,
          reason: `Event cancelled: ${reason}`.slice(0, 500),
          createdAt: festivalAt,
          updatedAt: festivalAt,
          dedupeKey: `team-invitation:${String(expired._id)}:invitation_expired`,
        },
      ],
      { session },
    );
  }
  return invitations.length;
}

async function withdrawActiveEntries(event, entries, actor, festivalAt, reason, session) {
  let withdrawnCount = 0;
  for (const entry of entries) {
    if (entry.status !== "confirmed" && entry.status !== "waitlisted") continue;
    entry.status = "withdrawn";
    entry.withdrawal = {
      actor,
      reason: `Event cancelled: ${reason}`.slice(0, 500),
      at: festivalAt,
    };
    entry.expiredAt = null;
    try {
      await entry.save({ session });
    } catch (error) {
      if (error.name === "VersionError") {
        throw new ApiError(409, "An event entry changed during cancellation; retry");
      }
      throw error;
    }
    withdrawnCount += 1;
  }
  return withdrawnCount;
}

async function notifyEntrants(event, entries, actor, festivalAt, reason, session) {
  const notifications = [];
  for (const entry of entries) {
    for (const participant of entry.roster) {
      notifications.push({
        recipient: participant.participant,
        event: event._id,
        eventCode: event.eventCode,
        action: "event_cancelled",
        entry: entry._id,
        ...(entry.team ? { team: entry.team, teamName: entry.teamName } : {}),
        actor,
        reason,
        createdAt: festivalAt,
        updatedAt: festivalAt,
        dedupeKey: `event-cancelled:${String(event._id)}:${String(entry._id)}:${idOf(participant.participant)}`,
      });
    }
  }
  if (notifications.length) {
    await Notification.create(notifications, { session });
  }
}

function assertCancellationReplay(event, input, user) {
  const record = event.cancellationRecord;
  if (
    record &&
    record.idempotencyKey === input.idempotencyKey &&
    record.reason === input.reason &&
    idOf(record.actor) === idOf(user._id)
  ) {
    return true;
  }
  throw new ApiError(409, "This event has already been cancelled");
}

async function cancelEvent(eventId, rawInput, user) {
  assertAdmin(user);
  if (!mongoose.isValidObjectId(eventId)) {
    throw new ApiError(400, "Event ID is invalid");
  }
  const input = validateInput(rawInput);

  return mongoose.connection.transaction(async (session) => {
    const event = await Event.findById(eventId).session(session);
    if (!event) throw new ApiError(404, "Event not found");
    if (event.status === "cancelled") {
      assertCancellationReplay(event, input, user);
      const settings = await FestivalSettings.findOne({}).session(session);
      return { event, festivalClock: settings?.festivalClock || event.cancellationRecord.festivalAt, replayed: true };
    }
    if (event.status !== "published") {
      throw new ApiError(409, "Only published events can be cancelled");
    }
    if (event.attendanceState !== "not_open") {
      throw new ApiError(409, "Events cannot be cancelled after attendance opens");
    }

    const settings = await FestivalSettings.findOne({}).session(session);
    if (!settings?.festivalClock || idOf(event.festival) !== idOf(settings._id)) {
      throw new ApiError(409, "Festival clock or event festival is unavailable");
    }

    await lockCancellationRecords(event, settings, session);

    const before = {
      status: event.status,
      programState: event.programState,
      venueRef: event.venueRef,
      programDay: event.programDay,
      sessionStartsAt: event.sessionStartsAt,
      sessionEndsAt: event.sessionEndsAt,
    };
    event.status = "cancelled";
    event.programState = "unscheduled";
    event.venueRef = null;
    event.programDay = null;
    event.sessionStartsAt = null;
    event.sessionEndsAt = null;
    event.venue = "Unscheduled";
    event.cancellationRecord = {
      actor: user._id,
      reason: input.reason,
      festivalAt: settings.festivalClock,
      eventCode: event.eventCode,
      title: event.title,
      idempotencyKey: input.idempotencyKey,
    };
    try {
      await event.save({ session });
    } catch (error) {
      if (error.name === "VersionError") {
        throw new ApiError(409, "Event changed during cancellation; reload and retry");
      }
      throw error;
    }

    const entries = await EventEntry.find({ event: event._id }).session(session);
    const invoices = await Invoice.find({ event: event._id }).session(session);
    const entriesById = new Map(entries.map((entry) => [idOf(entry._id), entry]));
    const invoicedEntryIds = new Set();
    for (const invoice of invoices) {
      const entry = entriesById.get(idOf(invoice.entry));
      if (!entry || idOf(invoice.event) !== idOf(event._id)) {
        throw new ApiError(409, "An event invoice refers to an unavailable entry");
      }
      if (invoicedEntryIds.has(idOf(entry._id))) {
        throw new ApiError(409, "An event entry has duplicate invoices");
      }
      invoicedEntryIds.add(idOf(entry._id));
      await refundService.createCancellationEntitlement({
        entry,
        event,
        invoice,
        actor: user._id,
        reason: input.reason,
        festivalAt: settings.festivalClock,
        session,
      });
    }
    if (
      entries.some(
        (entry) =>
          entry.status === "confirmed" && !invoicedEntryIds.has(idOf(entry._id)),
      )
    ) {
      throw new ApiError(409, "A confirmed event entry is missing its invoice");
    }
    const remainingPendingPayments = await PaymentSubmission.find({
      event: event._id,
      status: "pending",
    }).session(session);
    if (remainingPendingPayments.length) {
      throw new ApiError(409, "A pending payment is missing its matching event invoice");
    }

    const withdrawnCount = await withdrawActiveEntries(
      event,
      entries,
      user._id,
      settings.festivalClock,
      input.reason,
      session,
    );
    const expiredInvitationCount = await expireInvitations(
      event,
      user._id,
      settings.festivalClock,
      input.reason,
      session,
    );
    const revokedJudgeCount = await revokeJudgeAssignments(
      event,
      user._id,
      settings.festivalClock,
      session,
    );

    await notifyEntrants(
      event,
      entries,
      user._id,
      settings.festivalClock,
      input.reason,
      session,
    );
    await waitlistService.settleWaitlistsInSession(session);
    await AuditRecord.create(
      [
        {
          event: event._id,
          eventCode: event.eventCode,
          action: "event_cancelled",
          actorType: "user",
          actor: user._id,
          festivalAt: settings.festivalClock,
          relatedModel: "Event",
          relatedRecord: event._id,
          before,
          after: {
            status: event.status,
            programState: event.programState,
            withdrawnCount,
            expiredInvitationCount,
            revokedJudgeCount,
            invoicedEntryCount: invoices.length,
          },
          idempotencyKey: `event-cancel:${String(event._id)}:${createHash("sha256")
            .update(input.idempotencyKey)
            .digest("hex")}`,
        },
      ],
      { session },
    );
    return { event, festivalClock: settings.festivalClock, replayed: false };
  });
}

module.exports = { cancelEvent };
