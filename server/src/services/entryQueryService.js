const mongoose = require("mongoose");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const FestivalSettings = require("../models/FestivalSettings");
const ApiError = require("../utils/ApiError");

const maximumConfirmedEntries = 3;
const divisionOrder = { A: 0, B: 1, C: 2 };

function idOf(value) {
  return String(value?._id ?? value);
}

function assertParticipant(user) {
  if (!user || user.role !== "participant") {
    throw new ApiError(403, "Only participants can view their event entries");
  }
}

async function getMyEntries(user) {
  assertParticipant(user);
  const [entries, confirmedCount] = await Promise.all([
    EventEntry.find({ "roster.participant": user._id })
      .sort({ submittedAt: -1, _id: -1 }),
    EventEntry.countDocuments({
      status: "confirmed",
      "roster.participant": user._id,
    }),
  ]);
  return {
    entries,
    confirmedCount,
    remainingAllowance: Math.max(0, maximumConfirmedEntries - confirmedCount),
  };
}

async function getRegistrationSummary(eventId) {
  if (!mongoose.isValidObjectId(eventId)) {
    throw new ApiError(400, "Event ID is invalid");
  }
  const [event, settings] = await Promise.all([
    Event.findOne({ _id: eventId, status: "published" }),
    FestivalSettings.findOne({}),
  ]);
  if (!event) throw new ApiError(404, "Published event was not found");
  const [confirmed, queueSize] = await Promise.all([
    EventEntry.countDocuments({ event: event._id, status: "confirmed" }),
    EventEntry.countDocuments({ event: event._id, status: "waitlisted" }),
  ]);
  const clock = settings?.festivalClock;
  const registrationStatus = !clock || clock < event.startsAt
    ? "upcoming"
    : clock < event.endsAt
      ? "open"
      : "closed";
  return {
    eventId: event._id,
    eventCode: event.eventCode,
    capacity: event.capacity,
    occupancy: confirmed,
    vacancies: Math.max(0, event.capacity - confirmed),
    queueSize,
    registrationOpen: registrationStatus === "open",
    registrationStatus,
    registrationStartsAt: event.startsAt,
    registrationEndsAt: event.endsAt,
  };
}

async function getOwnedEventEntries(eventId, user) {
  if (!user || user.role !== "organizer") {
    throw new ApiError(403, "Only event organizers can inspect enrollment");
  }
  if (!mongoose.isValidObjectId(eventId)) {
    throw new ApiError(400, "Event ID is invalid");
  }
  const event = await Event.findById(eventId);
  if (!event || idOf(event.createdBy) !== idOf(user._id)) {
    throw new ApiError(404, "Owned event was not found");
  }

  const entries = await EventEntry.find({ event: event._id });
  entries.sort((left, right) => {
    const statusOrder = { confirmed: 0, waitlisted: 1 };
    const leftOrder = statusOrder[left.status] ?? 2;
    const rightOrder = statusOrder[right.status] ?? 2;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    if (left.status === "waitlisted" && right.status === "waitlisted") {
      const divisionDifference =
        divisionOrder[left.priorityDivision] -
        divisionOrder[right.priorityDivision];
      if (divisionDifference) return divisionDifference;
    }
    return (
      left.submittedAt - right.submittedAt ||
      idOf(left._id).localeCompare(idOf(right._id))
    );
  });

  const participantIds = [
    ...new Set(entries.flatMap((entry) =>
      entry.roster.map(({ participant }) => idOf(participant)),
    )),
  ];
  const confirmedCounts = new Map(
    await Promise.all(
      participantIds.map(async (participantId) => [
        participantId,
        await EventEntry.countDocuments({
          status: "confirmed",
          "roster.participant": participantId,
        }),
      ]),
    ),
  );

  let queuePosition = 0;
  const presentedEntries = entries.map((entry) => {
    if (entry.status === "waitlisted") queuePosition += 1;
    const blockers = entry.status === "waitlisted"
      ? entry.roster
          .filter(({ participant }) =>
            (confirmedCounts.get(idOf(participant)) || 0) >= maximumConfirmedEntries,
          )
          .map((member) => ({
            ...member.toObject(),
            confirmedEntries: confirmedCounts.get(idOf(member.participant)) || 0,
          }))
      : [];
    return {
      ...entry.toObject(),
      blockers,
      queuePosition: entry.status === "waitlisted" ? queuePosition : null,
    };
  });
  const confirmed = entries.filter((entry) => entry.status === "confirmed").length;
  return {
    event: {
      _id: event._id,
      eventCode: event.eventCode,
      title: event.title,
      format: event.format,
      status: event.status,
      capacity: event.capacity,
      feePkr: event.feePkr,
    },
    summary: {
      occupancy: confirmed,
      vacancies: Math.max(0, event.capacity - confirmed),
      queueSize: entries.filter((entry) => entry.status === "waitlisted").length,
    },
    entries: presentedEntries,
  };
}

module.exports = {
  getMyEntries,
  getOwnedEventEntries,
  getRegistrationSummary,
};
