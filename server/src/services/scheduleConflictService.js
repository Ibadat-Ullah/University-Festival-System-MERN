const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");

async function findOverlappingScheduledEvents(candidate, session) {
  return Event.find({
    _id: { $ne: candidate.eventId },
    ...(candidate.festival ? { festival: candidate.festival } : {}),
    programState: "scheduled",
    status: { $ne: "cancelled" },
    programDay: candidate.programDay,
    sessionStartsAt: { $lt: candidate.sessionEndsAt },
    sessionEndsAt: { $gt: candidate.sessionStartsAt },
  })
    .select("_id eventCode venueRef sessionStartsAt sessionEndsAt")
    .session(session);
}

async function findParticipantScheduleConflicts(
  candidate,
  entryGroups,
  session,
  overlappingEvents,
) {
  if (candidate.programState && candidate.programState !== "scheduled") return [];

  const groups = (entryGroups || []).filter(
    (group) => group.participantIds?.length,
  );
  if (!groups.length) return [];

  const overlapping =
    overlappingEvents ||
    (await findOverlappingScheduledEvents(candidate, session));
  if (!overlapping.length) return [];

  const participantIds = [
    ...new Set(groups.flatMap((group) => group.participantIds.map(String))),
  ];
  const entries = await EventEntry.find({
    event: { $in: overlapping.map(({ _id }) => _id) },
    status: "confirmed",
    "roster.participant": {
      $in: participantIds,
    },
  })
    .select("event roster.participant")
    .session(session);
  if (!entries.length) return [];

  const eventsById = new Map(
    overlapping.map((event) => [String(event._id), event]),
  );
  const conflicts = new Map();
  for (const group of groups) {
    const groupParticipantIds = new Set(group.participantIds.map(String));
    for (const entry of entries) {
      const event = eventsById.get(String(entry.event));
      if (!event) continue;
      const sharesParticipant = (entry.roster || []).some(({ participant }) =>
        groupParticipantIds.has(String(participant)),
      );
      if (!sharesParticipant) continue;

      const conflict = {
        type: "participant",
        ...(group.entryId ? { entryId: String(group.entryId) } : {}),
        conflictingEventId: String(event._id),
        conflictingEventCode: event.eventCode,
        programDay: candidate.programDay,
        sessionStartsAt: event.sessionStartsAt,
        sessionEndsAt: event.sessionEndsAt,
      };
      conflicts.set(
        `${conflict.entryId || "new"}:${conflict.conflictingEventId}`,
        conflict,
      );
    }
  }
  return [...conflicts.values()];
}

module.exports = {
  findOverlappingScheduledEvents,
  findParticipantScheduleConflicts,
};
