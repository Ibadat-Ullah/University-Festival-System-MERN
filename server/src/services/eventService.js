const { randomBytes } = require("node:crypto");
const Event = require("../models/Event");
const EventJudgeAssignment = require("../models/EventJudgeAssignment");
const ApiError = require("../utils/ApiError");
const { deriveEventState, exceedsConcurrentLimit } = require("../utils/eventRules");
const eventCancellationService = require("./eventCancellationService");
const {
  getFestivalWindow,
  isMinuteAligned,
} = require("../utils/festivalTime");
const {
  ensureDefaultSettings,
  lockDatesAfterPublication,
} = require("./settingsService");

const writableFields = [
  "title",
  "description",
  "format",
  "startsAt",
  "endsAt",
  "venue",
  "capacity",
  "feePkr",
];
const managerRoles = ["organizer", "admin"];
const eventFormats = ["Workshop", "Competition"];
const eventStates = ["Draft", "Upcoming", "Open", "Closed"];
const eventSorts = {
  default: {},
  closingAsc: { endsAt: 1, eventCode: -1 },
  closingDesc: { endsAt: -1, eventCode: -1 },
  feeAsc: { feePkr: 1, eventCode: -1 },
  feeDesc: { feePkr: -1, eventCode: -1 },
};

function judgeAssignmentVersionCondition(version = 0) {
  return version
    ? { judgeAssignmentVersion: version }
    : {
        $or: [
          { judgeAssignmentVersion: 0 },
          { judgeAssignmentVersion: { $exists: false } },
        ],
      };
}

async function listEvents({
  user,
  search,
  format,
  state,
  deadlinesOnly = false,
  sort = "default",
  page = "1",
  limit = "20",
}) {
  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  resolveEventSort(sort);
  const settings = await ensureDefaultSettings();
  const festivalClock = settings.festivalClock;
  const comparisonClock = festivalClock || new Date(0);
  const query = buildEventQuery({
    user,
    search,
    format,
    state,
    deadlinesOnly,
    festivalClock,
  });

  let eventQuery = Event.find(query)
    .populate("createdBy", "name email role")
    .populate("festival", "festivalName timezone currency");
  if (user?.role === "organizer") {
    eventQuery = eventQuery.populate("venueRef", "code name seatCount");
  }
  const matchingEvents = await eventQuery;
  const orderedEvents = sortEvents(matchingEvents, sort, comparisonClock);
  const total = orderedEvents.length;
  const events = orderedEvents.slice(
    (pageNumber - 1) * pageSize,
    pageNumber * pageSize,
  );

  return {
    events: events.map((event) => presentEvent(event, comparisonClock, user)),
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      pages: Math.ceil(total / pageSize),
    },
  };
}

async function getPublicEventSummary() {
  const settings = await ensureDefaultSettings();
  const totalPublishedEvents = await Event.countDocuments({ status: "published" });
  const deadlines = settings.festivalClock
    ? await Event.find({
        status: "published",
        endsAt: { $gt: settings.festivalClock },
      })
        .populate("createdBy", "name")
        .sort({ endsAt: 1, eventCode: -1 })
        .limit(3)
    : [];
  return {
    totalPublishedEvents,
    deadlines: deadlines.map((event) =>
      presentEvent(event, settings.festivalClock),
    ),
  };
}

async function getEventStats(user) {
  const settings = await ensureDefaultSettings();
  if (!settings.festivalClock) {
    throw new ApiError(409, "Festival clock is not configured");
  }
  const festivalClock = settings.festivalClock;
  const states = ["Draft", "Upcoming", "Open", "Closed"];
  const counts = await Promise.all(
    states.map((state) =>
      Event.countDocuments(
        buildEventQuery({ user, state, festivalClock, ownedOnly: true }),
      ),
    ),
  );
  const stats = Object.fromEntries(
    states.map((state, index) => [state.toLowerCase(), counts[index]]),
  );
  return { ...stats, total: counts.reduce((total, count) => total + count, 0) };
}

function buildEventQuery({
  user,
  search,
  format,
  state,
  deadlinesOnly = false,
  ownedOnly = false,
  festivalClock,
}) {
  const conditions = [];
  if (user?.role === "organizer") {
    conditions.push(
      ownedOnly
        ? { createdBy: user.id }
        : { $or: [{ status: "published" }, { createdBy: user.id }] },
    );
  } else if (user?.role !== "admin") {
    conditions.push({
      $or: [
        { status: "published" },
        {
          status: "cancelled",
          cancellationRecord: { $ne: null },
        },
      ],
    });
  }

  if (format) {
    if (!eventFormats.includes(format)) {
      throw new ApiError(400, "Format must be Workshop or Competition");
    }
    conditions.push({ format });
  }

  if (state) {
    if (!eventStates.includes(state)) {
      throw new ApiError(400, "State must be Draft, Upcoming, Open, or Closed");
    }
    if (!festivalClock) {
      throw new ApiError(409, "Festival clock is not configured");
    }
    const stateQueries = {
      Draft: { status: "draft" },
      Upcoming: { status: "published", startsAt: { $gt: festivalClock } },
      Open: {
        status: "published",
        startsAt: { $lte: festivalClock },
        endsAt: { $gt: festivalClock },
      },
      Closed: {
        $or: [
          { status: "cancelled" },
          { status: "published", endsAt: { $lte: festivalClock } },
        ],
      },
    };
    conditions.push(stateQueries[state]);
  }

  if (deadlinesOnly) {
    if (!festivalClock) {
      throw new ApiError(409, "Festival clock is not configured");
    }
    conditions.push({ status: "published", endsAt: { $gt: festivalClock } });
  }

  if (typeof search === "string" && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const searchConditions = [{ title: { $regex: escaped, $options: "i" } }];
    if (user?.role === "organizer" || user?.role === "admin") {
      searchConditions.push({
        eventCode: { $regex: escaped, $options: "i" },
      });
    }
    conditions.push(
      searchConditions.length === 1
        ? searchConditions[0]
        : { $or: searchConditions },
    );
  }

  if (conditions.length === 0) return {};
  return conditions.length === 1 ? conditions[0] : { $and: conditions };
}

function resolveEventSort(sort) {
  const resolvedSort = eventSorts[sort];
  if (!resolvedSort) {
    throw new ApiError(400, "Unsupported event sort order");
  }
  return { ...resolvedSort };
}

function sortEvents(events, sort, festivalClock) {
  const resolvedSort = resolveEventSort(sort);
  const stateOrder = { Open: 0, Upcoming: 1, Closed: 2, Draft: 3 };
  return [...events].sort((left, right) => {
    if (sort === "default") {
      const stateDifference =
        stateOrder[deriveEventState(left, festivalClock)] -
        stateOrder[deriveEventState(right, festivalClock)];
      if (stateDifference) return stateDifference;
      const closingDifference = left.endsAt.getTime() - right.endsAt.getTime();
      if (closingDifference) return closingDifference;
    } else {
      const [[field, direction]] = Object.entries(resolvedSort);
      const leftValue = left[field];
      const rightValue = right[field];
      if (leftValue !== rightValue) {
        return (leftValue < rightValue ? -1 : 1) * direction;
      }
    }
    if (left.eventCode === right.eventCode) return 0;
    return left.eventCode < right.eventCode ? 1 : -1;
  });
}

async function getEvent(id, user) {
  const [event, settings] = await Promise.all([
    Event.findById(id)
      .populate("createdBy", "name email role")
      .populate("festival", "festivalName timezone currency")
      .populate("venueRef", "code name"),
    ensureDefaultSettings(),
  ]);
  if (!event || !canReadEvent(event, user)) {
    throw new ApiError(404, "Event not found");
  }
  return presentEvent(event, settings.festivalClock, user);
}

async function createEvent(input, user) {
  const values = pickWritableFields(input);
  const settings = await ensureDefaultSettings();
  validateEventSchedule(values.startsAt, values.endsAt, settings);

  const event = await Event.create({
    ...values,
    eventCode: await generateEventCode(),
    createdBy: user.id,
    festival: settings.id,
  });
  return presentEvent(event, settings.festivalClock);
}

async function updateEvent(id, input, user) {
  const values = pickWritableFields(input);
  if (Object.keys(values).length === 0) {
    throw new ApiError(400, "Provide at least one event field to update");
  }

  const event = await Event.findById(id);
  if (!event) throw new ApiError(404, "Event not found");
  assertEventOwner(event, user);
  if (event.status === "cancelled") {
    throw new ApiError(409, "Cancelled events cannot be changed");
  }
  const settings = await ensureDefaultSettings();

  if (
    event.status === "published" &&
    settings.festivalClock >= event.startsAt &&
    Object.keys(values).some((field) => !["title", "description"].includes(field))
  ) {
    throw new ApiError(
      409,
      "After registration opens, only the event title and description can be changed",
    );
  }

  const scheduleUpdated =
    Object.prototype.hasOwnProperty.call(values, "startsAt") ||
    Object.prototype.hasOwnProperty.call(values, "endsAt");
  if (scheduleUpdated) {
    validateEventSchedule(
      values.startsAt ?? event.startsAt,
      values.endsAt ?? event.endsAt,
      settings,
    );
    if (
      event.status === "published" &&
      (values.startsAt ?? event.startsAt) <= settings.festivalClock
    ) {
      throw new ApiError(
        409,
        "Published registration windows may only be rescheduled before opening",
      );
    }
  }

  const updatedFormat = values.format ?? event.format;
  if (
    event.status === "published" &&
    updatedFormat === "Workshop" &&
    (scheduleUpdated || updatedFormat !== event.format)
  ) {
    await validateWorkshopOverlap(
      {
        startsAt: values.startsAt ?? event.startsAt,
        endsAt: values.endsAt ?? event.endsAt,
      },
      event.createdBy,
      event.id,
    );
  }

  const allocationTermsChanged =
    (values.format !== undefined && values.format !== event.format) ||
    (values.capacity !== undefined && values.capacity !== event.capacity) ||
    (values.venue !== undefined && values.venue !== event.venue);
  if (
    values.format === "Workshop" &&
    event.format !== "Workshop" &&
    (await EventJudgeAssignment.exists({
      event: event._id,
      state: "active",
    }))
  ) {
    throw new ApiError(
      409,
      "Remove judge assignments before changing a competition to a workshop",
    );
  }
  if (event.programState === "scheduled" && allocationTermsChanged) {
    throw new ApiError(
      409,
      "Event venue, format, and capacity cannot change after its first schedule",
    );
  }
  if (event.programState === "unscheduled" && allocationTermsChanged) {
    const updatedEvent = await Event.findOneAndUpdate(
      {
        _id: event._id,
        createdBy: event.createdBy,
        programState: "unscheduled",
        scheduleVersion: event.scheduleVersion,
        ...judgeAssignmentVersionCondition(event.judgeAssignmentVersion || 0),
      },
      { $set: values },
      { new: true, runValidators: true },
    );
    if (!updatedEvent) {
      throw new ApiError(409, "Event changed while being updated; reload and retry");
    }
    return presentEvent(updatedEvent, settings.festivalClock);
  }

  for (const [field, value] of Object.entries(values)) {
    event.set(field, value);
  }
  const updatedEvent = await event.save();
  return presentEvent(updatedEvent, settings.festivalClock);
}

async function publishEvent(id, user) {
  const event = await Event.findById(id);
  if (!event) throw new ApiError(404, "Event not found");
  assertEventOwner(event, user);
  if (event.status !== "draft") {
    throw new ApiError(409, "Only draft events can be published");
  }

  const settings = await ensureDefaultSettings();
  validateEventSchedule(event.startsAt, event.endsAt, settings);
  if (settings.festivalClock >= event.startsAt) {
    throw new ApiError(409, "Events can only be published before registration opens");
  }
  if (event.format === "Workshop") {
    await validateWorkshopOverlap(
      { startsAt: event.startsAt, endsAt: event.endsAt },
      event.createdBy,
      event.id,
    );
  }

  event.status = "published";
  const publishedEvent = await event.save();
  await lockDatesAfterPublication(settings.id);
  return presentEvent(publishedEvent, settings.festivalClock);
}

async function unpublishEvent(id, user) {
  const event = await Event.findById(id);
  if (!event) throw new ApiError(404, "Event not found");
  assertEventOwner(event, user);
  if (event.status !== "published") {
    throw new ApiError(409, "Only published events can be unpublished");
  }
  const settings = await ensureDefaultSettings();
  if (settings.festivalClock >= event.startsAt) {
    throw new ApiError(409, "Events can only be unpublished before registration opens");
  }

  event.status = "draft";
  const updatedEvent = await event.save();
  return presentEvent(updatedEvent, settings.festivalClock);
}

async function cancelEvent(id, input, user) {
  const result = await eventCancellationService.cancelEvent(id, input, user);
  return {
    event: presentEvent(result.event, result.festivalClock, user),
    replayed: result.replayed,
  };
}

async function deleteEvent(id, user) {
  const event = await Event.findById(id);
  if (!event) throw new ApiError(404, "Event not found");
  assertEventOwner(event, user);
  if (event.status === "cancelled") {
    throw new ApiError(409, "Cancelled events cannot be deleted");
  }
  if (event.programState === "scheduled") {
    throw new ApiError(409, "Scheduled events cannot be deleted");
  }
  if (event.status === "published") {
    const settings = await ensureDefaultSettings();
    if (settings.festivalClock >= event.startsAt) {
      throw new ApiError(409, "Events cannot be deleted after registration opens");
    }
  }
  if (
    await EventJudgeAssignment.exists({
      event: event._id,
      state: "active",
    })
  ) {
    throw new ApiError(
      409,
      "Clear active judge assignments before deleting an event",
    );
  }
  const deleted = await Event.deleteOne({
    _id: event._id,
    createdBy: event.createdBy,
    status: event.status,
    programState: "unscheduled",
    scheduleVersion: event.scheduleVersion,
    ...judgeAssignmentVersionCondition(event.judgeAssignmentVersion || 0),
  });
  if (deleted.deletedCount !== 1) {
    throw new ApiError(409, "Event changed while being deleted; reload and retry");
  }
}

async function validateWorkshopOverlap(candidate, ownerId, excludeId) {
  const query = {
    createdBy: ownerId,
    format: "Workshop",
    status: "published",
    startsAt: { $lt: candidate.endsAt },
    endsAt: { $gt: candidate.startsAt },
  };
  if (excludeId) query._id = { $ne: excludeId };

  const overlappingEvents = await Event.find(query).select("startsAt endsAt");
  if (exceedsConcurrentLimit(candidate, overlappingEvents)) {
    throw new ApiError(
      409,
      "An organizer may have at most two overlapping published workshops",
    );
  }
}

async function generateEventCode() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const eventCode = `EVT${randomBytes(5).toString("hex").toUpperCase()}`;
    if (!(await Event.exists({ eventCode }))) return eventCode;
  }
  throw new ApiError(503, "Unable to generate a unique event code");
}

function assertEventOwner(event, user) {
  const ownerId = event.createdBy?._id || event.createdBy;
  if (ownerId.toString() !== user.id) {
    throw new ApiError(403, "You can only manage events that you own");
  }
}

function canReadEvent(event, user) {
  if (event.status === "published") return true;
  if (event.status === "cancelled" && event.cancellationRecord) return true;
  if (!user || !managerRoles.includes(user.role)) return false;
  if (user.role === "admin") return true;
  const ownerId = event.createdBy?._id || event.createdBy;
  return ownerId.toString() === user.id;
}

function presentEvent(event, festivalClock, user) {
  const result = event.toObject();
  result.state = deriveEventState(result, festivalClock);
  if (result.cancellationRecord) {
    delete result.cancellationRecord.idempotencyKey;
    if (user?.role !== "admin") delete result.cancellationRecord.actor;
  }
  return result;
}

function validateEventSchedule(startsAtValue, endsAtValue, settings) {
  if (!settings.festivalStartDate) {
    throw new ApiError(409, "Configure festival dates before scheduling events");
  }

  const startsAt = parseEventTimestamp(startsAtValue);
  const endsAt = parseEventTimestamp(endsAtValue);
  if (!isMinuteAligned(startsAt) || !isMinuteAligned(endsAt)) {
    throw new ApiError(400, "Event times must use one-minute precision");
  }

  const window = getFestivalWindow(settings.festivalStartDate);
  if (endsAt <= startsAt || endsAt >= window.startsAt) {
    throw new ApiError(
      400,
      "Registration must open before it closes, and closing must be before the first festival day",
    );
  }
}

function parseEventTimestamp(value) {
  if (value instanceof Date) return value;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  ) {
    return new Date(Number.NaN);
  }
  return new Date(value);
}

function pickWritableFields(input) {
  const unknownFields = Object.keys(input).filter(
    (field) => !writableFields.includes(field),
  );
  if (unknownFields.length > 0) {
    throw new ApiError(400, `Unsupported event fields: ${unknownFields.join(", ")}`);
  }

  const values = {};
  for (const field of writableFields) {
    if (Object.prototype.hasOwnProperty.call(input, field)) {
      values[field] = input[field];
    }
  }
  return values;
}

module.exports = {
  buildEventQuery,
  cancelEvent,
  createEvent,
  deleteEvent,
  getEvent,
  getPublicEventSummary,
  getEventStats,
  listEvents,
  publishEvent,
  resolveEventSort,
  sortEvents,
  unpublishEvent,
  updateEvent,
  validateEventSchedule,
  validateWorkshopOverlap,
};
