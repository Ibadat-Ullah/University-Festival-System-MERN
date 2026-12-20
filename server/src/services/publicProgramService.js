const mongoose = require("mongoose");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const Venue = require("../models/Venue");
const ApiError = require("../utils/ApiError");
const { deriveEventState } = require("../utils/eventRules");
const { addDays, isValidDateOnly } = require("../utils/festivalTime");
const { ensureDefaultSettings } = require("./settingsService");

async function getPublicProgram(query = {}) {
  const settings = await ensureDefaultSettings();
  const days = settings.festivalStartDate
    ? [0, 1, 2].map((offset) => addDays(settings.festivalStartDate, offset))
    : [];
  const programDay = query.programDay;
  const venueId = query.venueId;

  if (programDay !== undefined) {
    if (!isValidDateOnly(programDay) || !days.includes(programDay)) {
      throw new ApiError(400, "Program day must be one of the three festival dates");
    }
  }
  if (venueId !== undefined && !mongoose.isValidObjectId(venueId)) {
    throw new ApiError(400, "Venue ID is invalid");
  }

  const festivalEvents = await Event.find({
    festival: settings._id,
    $or: [
      { status: "published" },
      {
        status: "cancelled",
        cancellationRecord: { $ne: null },
      },
    ],
  });
  const events = festivalEvents.filter(({ status }) => status === "published");
  const cancelledEvents = festivalEvents.filter(({ status }) => status === "cancelled");
  const scheduledEvents = events.filter(
    (event) => event.programState === "scheduled",
  );
  const unscheduledEvents = events.filter(
    (event) => event.programState !== "scheduled",
  );
  const venueIds = [
    ...new Set(
      scheduledEvents
        .filter((event) => event.venueRef)
        .map((event) => String(event.venueRef)),
    ),
  ];
  const venues = venueIds.length
    ? await Venue.find({
        _id: { $in: venueIds },
      }).select("_id code name")
    : [];
  const venuesById = new Map(
    venues.map((venue) => [String(venue._id), venue]),
  );

  for (const event of scheduledEvents) {
    if (!event.venueRef || !venuesById.has(String(event.venueRef))) {
      throw new ApiError(
        409,
        "A scheduled event references a venue that is no longer available",
      );
    }
  }

  const eventIds = events.map((event) => event._id);
  const occupancyRows = eventIds.length
    ? await EventEntry.aggregate([
        {
          $match: {
            event: { $in: eventIds },
            status: "confirmed",
          },
        },
        {
          $group: {
            _id: "$event",
            confirmedPlaces: { $sum: 1 },
          },
        },
      ])
    : [];
  const occupancyByEventId = new Map(
    occupancyRows.map((row) => [String(row._id), row.confirmedPlaces]),
  );
  const festivalClock = settings.festivalClock;
  const comparisonClock = festivalClock || new Date(0);
  const present = (event) => {
    const result = event.toObject();
    result.state = deriveEventState(result, comparisonClock);
    result.registrationStatus = !festivalClock || festivalClock < event.startsAt
      ? "upcoming"
      : festivalClock < event.endsAt
        ? "open"
        : "closed";
    result.registrationOpen = result.registrationStatus === "open";
    result.remainingPlaces = Math.max(
      0,
      event.capacity - (occupancyByEventId.get(String(event._id)) || 0),
    );
    if (event.programState === "scheduled") {
      const venue = venuesById.get(String(event.venueRef));
      result.venueRef = {
        _id: venue._id,
        code: venue.code,
        name: venue.name,
      };
    } else {
      result.venueRef = null;
    }
    return result;
  };

  const filteredScheduled = scheduledEvents
    .filter((event) => !programDay || event.programDay === programDay)
    .filter((event) => !venueId || String(event.venueRef) === venueId)
    .sort(
      (left, right) =>
        left.programDay.localeCompare(right.programDay) ||
        left.sessionStartsAt - right.sessionStartsAt ||
        left.eventCode.localeCompare(right.eventCode),
    );
  const orderedUnscheduled = unscheduledEvents.sort((left, right) =>
    left.eventCode.localeCompare(right.eventCode),
  );
  const publicCancellationRecords = cancelledEvents
    .sort((left, right) => left.eventCode.localeCompare(right.eventCode))
    .map((event) => {
      const result = event.toObject();
      result.state = deriveEventState(result, comparisonClock);
      if (result.cancellationRecord) {
        delete result.cancellationRecord.actor;
        delete result.cancellationRecord.idempotencyKey;
      }
      return result;
    });

  return {
    festival: {
      name: settings.festivalName,
      timezone: settings.timezone,
      startDate: settings.festivalStartDate,
      endDate: settings.festivalEndDate,
      clock: festivalClock,
    },
    days,
    venues: venues
      .map(({ _id, code, name }) => ({ _id, code, name }))
      .sort((left, right) => left.code.localeCompare(right.code)),
    scheduledEvents: filteredScheduled.map(present),
    unscheduledEvents: orderedUnscheduled.map(present),
    cancelledEvents: publicCancellationRecords,
    filters: {
      programDay: programDay || "",
      venueId: venueId || "",
    },
  };
}

module.exports = { getPublicProgram };
