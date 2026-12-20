const mongoose = require("mongoose");
const AttendanceRecord = require("../models/AttendanceRecord");
const AuditRecord = require("../models/AuditRecord");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const EventSessionAllocation = require("../models/EventSessionAllocation");
const FestivalSettings = require("../models/FestivalSettings");
const Invoice = require("../models/Invoice");
const Notification = require("../models/Notification");
const Venue = require("../models/Venue");
const ApiError = require("../utils/ApiError");

function assertOrganizer(user) {
  if (!user || user.role !== "organizer") {
    throw new ApiError(403, "Only event organizers can manage attendance");
  }
}

function assertId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, `${label} is invalid`);
  }
}

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function assertEventOwner(event, user) {
  if (!event || !sameId(event.createdBy, user._id)) {
    throw new ApiError(404, "Owned event was not found");
  }
}

function assertBodyFields(input, allowedFields, requiredFields = []) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpected = Object.keys(input).find(
    (field) => !allowedFields.includes(field),
  );
  if (unexpected) throw new ApiError(400, `Unexpected field: ${unexpected}`);
  const missing = requiredFields.find(
    (field) => !Object.prototype.hasOwnProperty.call(input, field),
  );
  if (missing) throw new ApiError(400, `${missing} is required`);
}

async function lockFestivalClock(session) {
  const settings = await FestivalSettings.findOne({ key: "default" }).session(session);
  if (!settings?.festivalClock) {
    throw new ApiError(409, "Festival dates and clock are not configured");
  }
  const lockedSettings = await FestivalSettings.findOneAndUpdate(
    { _id: settings._id, festivalClock: settings.festivalClock },
    { $inc: { registrationLockVersion: 1 } },
    { new: true, runValidators: true, session, timestamps: false },
  );
  if (!lockedSettings) {
    throw new ApiError(409, "Festival clock changed; reload and retry attendance");
  }
  return settings;
}

async function lockEvent(event, user, session) {
  const result = await Event.updateOne(
    {
      _id: event._id,
      createdBy: user._id,
      status: event.status,
      attendanceState: event.attendanceState,
      scheduleVersion: event.scheduleVersion,
    },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (result.matchedCount !== 1) {
    throw new ApiError(409, "Event changed; reload and retry attendance");
  }
}

async function getEvent(eventId, user, session) {
  const query = Event.findById(eventId);
  const event = await (session ? query.session(session) : query);
  assertEventOwner(event, user);
  return event;
}

async function getCurrentAllocation(event, session) {
  if (event.programState !== "scheduled" || event.scheduleVersion < 1) {
    return null;
  }
  const allocationQuery = EventSessionAllocation.findOne({
    event: event._id,
    version: event.scheduleVersion,
  });
  const allocation = await (session
    ? allocationQuery.session(session)
    : allocationQuery);
  if (
    !allocation ||
    !sameId(event.venueRef, allocation.venue) ||
    event.programDay !== allocation.programDay ||
    event.sessionStartsAt?.getTime() !== allocation.sessionStartsAt?.getTime() ||
    event.sessionEndsAt?.getTime() !== allocation.sessionEndsAt?.getTime() ||
    event.format !== allocation.eventFormat ||
    event.capacity !== allocation.eventCapacitySnapshot
  ) {
    return null;
  }
  const venueQuery = Venue.findById(allocation.venue);
  const venue = await (session ? venueQuery.session(session) : venueQuery);
  if (!venue || venue.status !== "active") return null;
  return allocation;
}

function makeAttendanceRecord(event, entry, allocation, user, openedAt) {
  const rosterSnapshot = entry.roster.map(({ participant, name }) => ({
    participant,
    name,
    isCaptain: Boolean(entry.captain && sameId(entry.captain, participant)),
  }));
  return {
    event: event._id,
    entry: entry._id,
    allocation: allocation._id,
    allocationVersion: allocation.version,
    venueCode: allocation.venueCode,
    venueName: allocation.venueName,
    programDay: allocation.programDay,
    sessionStartsAt: allocation.sessionStartsAt,
    sessionEndsAt: allocation.sessionEndsAt,
    rosterSnapshot,
    decisions: rosterSnapshot.map(({ participant }) => ({
      participant,
      status: "pending",
      decidedBy: null,
      decidedAt: null,
    })),
    state: "open",
    openedBy: user._id,
    openedAt,
  };
}

function makeAttendanceNotifications(event, records, action, actor, festivalAt) {
  return records.flatMap((record) =>
    record.rosterSnapshot.map(({ participant }) => ({
      recipient: participant,
      event: event._id,
      eventCode: event.eventCode,
      action,
      entry: record.entry,
      actor,
      createdAt: festivalAt,
      updatedAt: festivalAt,
      dedupeKey: `attendance:${String(event._id)}:${String(record.entry)}:${action}:${String(participant)}`,
    })),
  );
}

function assertScheduledPublishedEvent(event) {
  if (event.status !== "published") {
    throw new ApiError(409, "Attendance can be opened only for a published event");
  }
  if (event.programState !== "scheduled" || event.scheduleVersion < 1) {
    throw new ApiError(409, "Schedule the event before opening attendance");
  }
}

async function openAttendance(eventId, user) {
  assertOrganizer(user);
  assertId(eventId, "Event ID");

  return mongoose.connection.transaction(async (session) => {
    const settings = await lockFestivalClock(session);
    const event = await getEvent(eventId, user, session);
    if (event.attendanceState !== "not_open") {
      throw new ApiError(409, "Attendance has already been opened");
    }
    assertScheduledPublishedEvent(event);
    if (String(event.festival) !== String(settings._id)) {
      throw new ApiError(409, "Event does not belong to the configured festival");
    }
    if (settings.festivalClock < event.endsAt) {
      throw new ApiError(409, "Attendance can open only after registration closes");
    }

    await lockEvent(event, user, session);
    const allocation = await getCurrentAllocation(event, session);
    if (!allocation) {
      throw new ApiError(409, "Event does not have a valid current venue and session allocation");
    }

    const confirmedEntries = await EventEntry.find({
      event: event._id,
      status: "confirmed",
    }).session(session);
    const recordDocuments = [];
    for (const entry of confirmedEntries) {
      const invoice = await Invoice.findOne({ entry: entry._id }).session(session);
      if (!invoice) {
        throw new ApiError(409, "A confirmed entry is missing its invoice");
      }
      if (!entry.roster?.length) {
        throw new ApiError(409, "A confirmed entry has no roster to record");
      }
      recordDocuments.push(
        makeAttendanceRecord(
          event,
          entry,
          allocation,
          user,
          settings.festivalClock,
        ),
      );
    }
    const records = recordDocuments.length
      ? await AttendanceRecord.create(recordDocuments, { session })
      : [];

    event.attendanceState = "open";
    event.attendanceOpenedAt = settings.festivalClock;
    await event.save({ session });

    await AuditRecord.create(
      [
        {
          event: event._id,
          eventCode: event.eventCode,
          action: "attendance_opened",
          actorType: "user",
          actor: user._id,
          festivalAt: settings.festivalClock,
          relatedModel: "Event",
          relatedRecord: event._id,
          after: {
            allocation: allocation._id,
            allocationVersion: allocation.version,
            venueCode: allocation.venueCode,
            programDay: allocation.programDay,
            sessionStartsAt: allocation.sessionStartsAt,
            sessionEndsAt: allocation.sessionEndsAt,
            attendanceRecordCount: records.length,
          },
          idempotencyKey: `attendance-open:${String(event._id)}:${allocation.version}`,
        },
      ],
      { session },
    );

    const notifications = makeAttendanceNotifications(
      event,
      records,
      "attendance_opened",
      user._id,
      settings.festivalClock,
    );
    if (notifications.length) await Notification.create(notifications, { session });

    return { event, records };
  });
}

async function getAttendance(eventId, user) {
  assertOrganizer(user);
  assertId(eventId, "Event ID");
  const event = await getEvent(eventId, user);
  const settings = await FestivalSettings.findOne({ key: "default" });
  const allocation = await getCurrentAllocation(event);
  const records = await AttendanceRecord.find({ event: event._id }).sort({
    venueCode: 1,
    entry: 1,
  });
  const confirmedEntries = await EventEntry.find({
    event: event._id,
    status: "confirmed",
  }).select("_id roster.participant");
  const entryIds = records.map(({ entry }) => String(entry));
  const invoices = entryIds.length
    ? await Invoice.find({ entry: { $in: entryIds } })
    : [];
  const invoiceByEntry = new Map(
    invoices.map((invoice) => [String(invoice.entry), invoice]),
  );
  const recordEntries = new Set(entryIds);
  const confirmedMemberCount = confirmedEntries.reduce((count, entry) => {
    const record = records.find(({ entry: recordEntry }) =>
      sameId(recordEntry, entry._id),
    );
    return count + (record ? record.rosterSnapshot.length : (entry.roster?.length || 0));
  }, 0);
  const decisions = records.flatMap(({ decisions: recordDecisions }) => recordDecisions);
  const pendingCount = decisions.filter(({ status }) => status === "pending").length;
  const canOpen =
    event.status === "published" &&
    event.attendanceState === "not_open" &&
    Boolean(allocation) &&
    Boolean(settings?.festivalClock && settings.festivalClock >= event.endsAt);

  return {
    event: {
      id: String(event._id),
      eventCode: event.eventCode,
      title: event.title,
      status: event.status,
      registrationEndsAt: event.endsAt,
      attendanceState: event.attendanceState,
      attendanceOpenedAt: event.attendanceOpenedAt,
      attendanceFinalizedAt: event.attendanceFinalizedAt,
    },
    festivalClock: settings?.festivalClock || null,
    allocation: allocation
      ? {
          id: String(allocation._id),
          version: allocation.version,
          venueCode: allocation.venueCode,
          venueName: allocation.venueName,
          programDay: allocation.programDay,
          sessionStartsAt: allocation.sessionStartsAt,
          sessionEndsAt: allocation.sessionEndsAt,
        }
      : null,
    records: records.map((record) => {
      const invoice = invoiceByEntry.get(String(record.entry));
      return {
        id: String(record._id),
        entryId: String(record.entry),
        state: record.state,
        venueCode: record.venueCode,
        venueName: record.venueName,
        programDay: record.programDay,
        sessionStartsAt: record.sessionStartsAt,
        sessionEndsAt: record.sessionEndsAt,
        rosterSnapshot: record.rosterSnapshot,
        decisions: record.decisions,
        openedAt: record.openedAt,
        finalizedAt: record.finalizedAt,
        invoice: invoice
          ? {
              status: invoice.status,
              amountDuePkr: invoice.amountDuePkr,
              verifiedAmountPkr: invoice.verifiedAmountPkr,
              balancePkr: invoice.balancePkr,
              fullySettled:
                invoice.status === "settled" &&
                invoice.balancePkr === 0 &&
                invoice.verifiedAmountPkr === invoice.amountDuePkr,
            }
          : null,
      };
    }),
    summary: {
      confirmedEntryCount: confirmedEntries.length,
      attendanceRecordCount: records.length,
      confirmedMemberCount,
      decidedMemberCount: decisions.length - pendingCount,
      pendingMemberCount: pendingCount,
      presentCount: decisions.filter(({ status }) => status === "present").length,
      absentCount: decisions.filter(({ status }) => status === "absent").length,
      entriesMissingRecords: confirmedEntries.filter(
        ({ _id }) => !recordEntries.has(String(_id)),
      ).length,
    },
    canOpen,
    canFinalize:
      event.attendanceState === "open" &&
      pendingCount === 0 &&
      confirmedEntries.length === records.length &&
      confirmedMemberCount === decisions.length,
  };
}

async function updateAttendanceDecision(eventId, entryId, input, user) {
  assertOrganizer(user);
  assertId(eventId, "Event ID");
  assertId(entryId, "Entry ID");
  assertBodyFields(input, ["participantId", "status"], ["participantId", "status"]);
  assertId(input.participantId, "Participant ID");
  if (!["present", "absent"].includes(input.status)) {
    throw new ApiError(400, "Attendance status must be present or absent");
  }

  return mongoose.connection.transaction(async (session) => {
    const settings = await lockFestivalClock(session);
    const event = await getEvent(eventId, user, session);
    if (event.attendanceState !== "open") {
      throw new ApiError(409, "Attendance is not open for updates");
    }
    await lockEvent(event, user, session);

    const record = await AttendanceRecord.findOne({
      event: event._id,
      entry: entryId,
    }).session(session);
    if (!record || record.state !== "open") {
      throw new ApiError(404, "Open attendance record was not found");
    }
    const decision = record.decisions.find(({ participant }) =>
      sameId(participant, input.participantId),
    );
    if (!decision) {
      throw new ApiError(404, "Participant is not on this attendance roster");
    }
    if (input.status === "present") {
      const invoice = await Invoice.findOne({ entry: record.entry }).session(session);
      if (
        !invoice ||
        invoice.status !== "settled" ||
        invoice.balancePkr !== 0 ||
        invoice.verifiedAmountPkr !== invoice.amountDuePkr
      ) {
        throw new ApiError(
          409,
          "Only members of fully settled entries can be marked present",
        );
      }
    }

    decision.status = input.status;
    decision.decidedBy = user._id;
    decision.decidedAt = settings.festivalClock;
    await record.save({ session });
    return { record, decision };
  });
}

async function finalizeAttendance(eventId, user) {
  assertOrganizer(user);
  assertId(eventId, "Event ID");

  return mongoose.connection.transaction(async (session) => {
    const settings = await lockFestivalClock(session);
    const event = await getEvent(eventId, user, session);
    if (event.attendanceState !== "open") {
      throw new ApiError(409, "Only open attendance can be finalized");
    }
    await lockEvent(event, user, session);

    const records = await AttendanceRecord.find({
      event: event._id,
      state: "open",
    }).session(session);
    const confirmedEntries = await EventEntry.find({
      event: event._id,
      status: "confirmed",
    })
      .select("_id")
      .session(session);
    const recordEntryIds = new Set(records.map(({ entry }) => String(entry)));
    if (
      confirmedEntries.some(({ _id }) => !recordEntryIds.has(String(_id))) ||
      records.length !== confirmedEntries.length
    ) {
      throw new ApiError(409, "Attendance is incomplete; every confirmed entry requires a record");
    }
    if (records.some((record) =>
      record.decisions.some(({ status }) => status === "pending"),
    )) {
      throw new ApiError(409, "Record present or absent for every confirmed member before finalizing");
    }

    for (const record of records) {
      record.state = "final";
      record.finalizedBy = user._id;
      record.finalizedAt = settings.festivalClock;
      await record.save({ session });
    }

    event.attendanceState = "final";
    event.attendanceFinalizedAt = settings.festivalClock;
    await event.save({ session });

    await AuditRecord.create(
      [
        {
          event: event._id,
          eventCode: event.eventCode,
          action: "attendance_finalized",
          actorType: "user",
          actor: user._id,
          festivalAt: settings.festivalClock,
          relatedModel: "Event",
          relatedRecord: event._id,
          before: { attendanceState: "open" },
          after: {
            attendanceState: "final",
            attendanceRecordCount: records.length,
            finalizedAt: settings.festivalClock,
          },
          idempotencyKey: `attendance-final:${String(event._id)}`,
        },
      ],
      { session },
    );

    const notifications = makeAttendanceNotifications(
      event,
      records,
      "attendance_finalized",
      user._id,
      settings.festivalClock,
    );
    if (notifications.length) await Notification.create(notifications, { session });

    return { event, records };
  });
}

module.exports = {
  finalizeAttendance,
  getAttendance,
  openAttendance,
  updateAttendanceDecision,
};
