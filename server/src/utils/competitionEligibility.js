function assessCompetitionAttendance(rosterSnapshot, decisions) {
  const roster = rosterSnapshot || [];
  const memberDecisions = decisions || [];
  if (!roster.length) {
    return { qualified: false, reason: "The submitted team roster is empty." };
  }
  const rosterIds = roster.map(({ participant }) => String(participant));
  if (new Set(rosterIds).size !== rosterIds.length) {
    return { qualified: false, reason: "The submitted team roster contains duplicate members." };
  }
  const captainMembers = roster.filter(({ isCaptain }) => isCaptain);
  if (captainMembers.length !== 1) {
    return { qualified: false, reason: "The submitted team roster must contain exactly one captain." };
  }
  if (memberDecisions.length !== roster.length) {
    return {
      qualified: false,
      reason: "Final attendance is missing a decision for one or more roster members.",
    };
  }
  const decisionIds = memberDecisions.map(({ participant }) => String(participant));
  if (
    new Set(decisionIds).size !== decisionIds.length ||
    rosterIds.some((participantId) => !decisionIds.includes(participantId))
  ) {
    return {
      qualified: false,
      reason: "Final attendance does not match the submitted team roster.",
    };
  }
  const decisionByParticipant = new Map(
    memberDecisions.map(({ participant, status }) => [
      String(participant),
      status,
    ]),
  );
  const captain = captainMembers[0];
  if (decisionByParticipant.get(String(captain.participant)) !== "present") {
    return {
      qualified: false,
      reason: "The team captain was not present.",
      requiredPresentCount: Math.ceil(roster.length * 0.75),
      presentCount: roster.filter(
        ({ participant }) =>
          decisionByParticipant.get(String(participant)) === "present",
      ).length,
      rosterCount: roster.length,
    };
  }
  const presentCount = roster.filter(
    ({ participant }) =>
      decisionByParticipant.get(String(participant)) === "present",
  ).length;
  const requiredPresentCount = Math.ceil(roster.length * 0.75);
  if (presentCount < requiredPresentCount) {
    return {
      qualified: false,
      reason: `Only ${presentCount} of ${roster.length} members were present; at least ${requiredPresentCount} are required.`,
      requiredPresentCount,
      presentCount,
      rosterCount: roster.length,
    };
  }
  return {
    qualified: true,
    requiredPresentCount,
    presentCount,
    rosterCount: roster.length,
  };
}

function isAttendanceQualified(rosterSnapshot, decisions) {
  return assessCompetitionAttendance(rosterSnapshot, decisions).qualified;
}

module.exports = {
  assessCompetitionAttendance,
  isAttendanceQualified,
};
