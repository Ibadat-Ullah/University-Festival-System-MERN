const mongoose = require("mongoose");
const Appeal = require("../models/Appeal");
const AppealDecision = require("../models/AppealDecision");
const AuditRecord = require("../models/AuditRecord");
const Event = require("../models/Event");
const EventEntry = require("../models/EventEntry");
const FestivalSettings = require("../models/FestivalSettings");
const Notification = require("../models/Notification");
const ResultPublication = require("../models/ResultPublication");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const rankingService = require("./rankingService");

const APPEAL_WINDOW_MS = 12 * 60 * 60 * 1000;
const CRITERIA = {
  Design: "design",
  Execution: "execution",
  Impact: "impact",
};

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function assertId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, `${label} is invalid`);
  }
}

function assertRole(user, role, message) {
  if (!user || user.role !== role) throw new ApiError(403, message);
}

function assertBodyFields(input, allowedFields, label) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object");
  }
  const unexpected = Object.keys(input).filter(
    (key) => !allowedFields.includes(key),
  );
  if (unexpected.length) {
    throw new ApiError(400, `Unsupported ${label} fields: ${unexpected.join(", ")}`);
  }
}

function positiveVersion(value, label) {
  const version = Number(value);
  if (!Number.isInteger(version) || version < 1) {
    throw new ApiError(400, `${label} must be a positive whole number`);
  }
  return version;
}

function decimalString(value) {
  return value?.toString?.() ?? String(value ?? "");
}

function addAppealWindow(publishedAt) {
  return new Date(new Date(publishedAt).getTime() + APPEAL_WINDOW_MS);
}

async function lockFestivalClock(session) {
  const settings = await FestivalSettings.findOne({ key: "default" }).session(session);
  if (!settings?.festivalClock) {
    throw new ApiError(409, "Festival clock is not configured");
  }
  const locked = await FestivalSettings.findOneAndUpdate(
    { _id: settings._id, festivalClock: settings.festivalClock },
    { $inc: { registrationLockVersion: 1 } },
    { new: true, runValidators: true, session, timestamps: false },
  );
  if (!locked) throw new ApiError(409, "Festival clock changed; reload and retry");
  return settings;
}

async function lockEvent(event, session) {
  const result = await Event.updateOne(
    {
      _id: event._id,
      status: event.status,
      format: "Competition",
      programState: "scheduled",
      attendanceState: "final",
      scheduleVersion: event.scheduleVersion,
      judgeAssignmentVersion: event.judgeAssignmentVersion,
    },
    { $inc: { registrationLockVersion: 1 } },
    { session, timestamps: false },
  );
  if (result.matchedCount !== 1) {
    throw new ApiError(409, "Competition changed; reload and retry");
  }
}

async function findLatestPublication(eventId, session) {
  let query = ResultPublication.findOne({ event: eventId }).sort({ version: -1 });
  if (session) query = query.session(session);
  return query;
}

function criterionValue(ranking, criterion) {
  const field = CRITERIA[criterion];
  return ranking?.[`${field}Average`];
}

function presentRankedTeam(team) {
  return {
    teamName: team.teamName,
    designAverage: decimalString(team.designAverage),
    executionAverage: decimalString(team.executionAverage),
    impactAverage: decimalString(team.impactAverage),
    weightedTotal: decimalString(team.weightedTotal),
    rank: team.rank,
  };
}

function presentPublication(publication) {
  return {
    id: String(publication._id),
    version: publication.version,
    publishedAt: publication.publishedAt,
    rankings: publication.rankings.map(presentRankedTeam),
    excludedTeamCount: publication.excludedTeams.length,
  };
}

function hasParticipant(team, participantId) {
  return team.rosterSnapshot.some(({ participant }) =>
    sameId(participant, participantId),
  );
}

function decisionIsFulfilled(decision, latestPublication) {
  return Boolean(
    decision &&
      latestPublication &&
      decision.decision === "accepted" &&
      latestPublication.version === decision.reviewedPublicationVersion + 1 &&
      sameId(latestPublication.triggeredByAppealDecision, decision._id),
  );
}

function appealNeedsFreshReview(latestPublication, latestDecision) {
  if (!latestPublication || !latestDecision) return false;
  return (
    latestDecision.reviewedPublicationVersion !== latestPublication.version &&
    !decisionIsFulfilled(latestDecision, latestPublication)
  );
}

function addPublicationNotifications(event, publication, actor) {
  return publication.rankings.flatMap((team) =>
    team.rosterSnapshot.map(({ participant }) => ({
      recipient: participant,
      event: event._id,
      eventCode: event.eventCode,
      action: "results_published",
      entry: team.entry,
      team: team.team,
      teamName: team.teamName,
      actor,
      reason: `Results version ${publication.version} is available.`,
      dedupeKey: `results-published:${String(publication._id)}:${String(team.entry)}:${String(participant)}`,
      createdAt: publication.publishedAt,
      updatedAt: publication.publishedAt,
    })),
  );
}

async function publishResults(eventId, user) {
  assertRole(user, "organizer", "Only the event owner can publish results");
  assertId(eventId, "Event ID");

  try {
    return await mongoose.connection.transaction(async (session) => {
      const settings = await lockFestivalClock(session);
      const event = await Event.findById(eventId).session(session);
      if (!event || event.status !== "published") {
        throw new ApiError(404, "Published competition was not found");
      }
      if (!sameId(event.createdBy, user._id)) {
        throw new ApiError(403, "Only the event owner can publish results");
      }
      if (event.format !== "Competition") {
        throw new ApiError(409, "Workshops do not have competitive results");
      }
      await lockEvent(event, session);
      if (await findLatestPublication(event._id, session)) {
        throw new ApiError(409, "Results have already been published for this competition");
      }

      const calculated = await rankingService.calculateEventRankings(
        event._id,
        session,
      );
      if (!calculated.rankings.length) {
        throw new ApiError(409, "At least one team must qualify before results can be published");
      }
      const [publication] = await ResultPublication.create(
        [
          {
            event: event._id,
            eventCode: event.eventCode,
            version: 1,
            publishedBy: user._id,
            publishedAt: settings.festivalClock,
            rankings: calculated.rankings,
            excludedTeams: calculated.excludedTeams,
          },
        ],
        { session },
      );
      await AuditRecord.create(
        [
          {
            event: event._id,
            eventCode: event.eventCode,
            action: "results_published",
            actorType: "user",
            actor: user._id,
            festivalAt: settings.festivalClock,
            relatedModel: "ResultPublication",
            relatedRecord: publication._id,
            before: null,
            after: {
              version: publication.version,
              rankedTeamCount: publication.rankings.length,
              excludedTeamCount: publication.excludedTeams.length,
            },
            idempotencyKey: `results-published:${String(event._id)}:${publication.version}`,
          },
        ],
        { session },
      );
      const notifications = addPublicationNotifications(
        event,
        publication,
        user._id,
      );
      if (notifications.length) {
        await Notification.create(notifications, { session });
      }
      return {
        publication: presentPublication(publication),
      };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "Results were published concurrently; reload to view the current version");
    }
    throw error;
  }
}

async function listPublishedCompetitions() {
  const publications = await ResultPublication.find({})
    .select("event eventCode version publishedAt")
    .sort({ event: 1, version: -1 });
  const eventIds = [...new Set(publications.map(({ event }) => String(event)))];
  if (!eventIds.length) return { competitions: [] };
  const events = await Event.find({ _id: { $in: eventIds } }).select(
    "_id eventCode title",
  );
  const eventById = new Map(events.map((event) => [String(event._id), event]));
  const competitionById = new Map();
  for (const publication of publications) {
    const key = String(publication.event);
    const event = eventById.get(key);
    if (!event) continue;
    let competition = competitionById.get(key);
    if (!competition) {
      competition = {
        eventId: key,
        eventCode: event.eventCode,
        title: event.title,
        latestVersion: publication.version,
        versions: [],
      };
      competitionById.set(key, competition);
    }
    competition.versions.push({
      version: publication.version,
      publishedAt: publication.publishedAt,
    });
  }
  return {
    competitions: [...competitionById.values()].sort((left, right) =>
      left.eventCode.localeCompare(right.eventCode),
    ),
  };
}

async function getPublicResults(eventId, requestedVersion) {
  assertId(eventId, "Event ID");
  const event = await Event.findById(eventId).select("_id eventCode title format");
  if (!event) throw new ApiError(404, "Published results were not found");
  const versions = await ResultPublication.find({ event: event._id })
    .select("_id version publishedAt")
    .sort({ version: -1 });
  if (!versions.length) throw new ApiError(404, "Published results were not found");
  const version =
    requestedVersion === undefined
      ? versions[0].version
      : positiveVersion(requestedVersion, "Publication version");
  const publication = await ResultPublication.findOne({
    event: event._id,
    version,
  });
  if (!publication) throw new ApiError(404, "Publication version was not found");
  return {
    event: {
      id: String(event._id),
      eventCode: event.eventCode,
      title: event.title,
    },
    versions: versions.map(({ version: itemVersion, publishedAt }) => ({
      version: itemVersion,
      publishedAt,
    })),
    publication: presentPublication(publication),
  };
}

async function getMyResults(eventId, requestedVersion, user) {
  assertRole(user, "participant", "Only participants can access personal results");
  assertId(eventId, "Event ID");
  const event = await Event.findById(eventId).select("_id eventCode title");
  if (!event) throw new ApiError(404, "Published results were not found");
  const versions = await ResultPublication.find({ event: event._id })
    .sort({ version: -1 });
  if (!versions.length) throw new ApiError(404, "Published results were not found");
  const latestPublication = versions[0];
  const version =
    requestedVersion === undefined
      ? latestPublication.version
      : positiveVersion(requestedVersion, "Publication version");
  const publication = versions.find(({ version: itemVersion }) => itemVersion === version);
  if (!publication) throw new ApiError(404, "Publication version was not found");
  const teamResult =
    publication.rankings.find((team) => hasParticipant(team, user._id)) || null;
  const excludedTeam =
    publication.excludedTeams.find((team) => hasParticipant(team, user._id)) || null;
  if (!teamResult && !excludedTeam) {
    throw new ApiError(404, "You are not a member of a team in this competition");
  }

  const ownEntry = teamResult || excludedTeam;
  const captain = ownEntry.rosterSnapshot.find(({ isCaptain }) => isCaptain);
  const firstPublication = versions.find(({ version: itemVersion }) => itemVersion === 1);
  const settings = await FestivalSettings.findOne({ key: "default" }).select(
    "festivalClock",
  );
  const appeal = teamResult
    ? await Appeal.findOne({ event: event._id, entry: ownEntry.entry }).select(
        "_id criterion grounds status challengedVersion submittedAt",
      )
    : null;
  const appealDecisions = appeal
    ? await AppealDecision.find({ appeal: appeal._id }).sort({
        decisionVersion: 1,
      })
    : [];
  const closesAt = firstPublication
    ? addAppealWindow(firstPublication.publishedAt)
    : null;
  const clock = settings?.festivalClock || null;
  const appealWindowOpen = Boolean(
    clock &&
      firstPublication &&
      clock >= firstPublication.publishedAt &&
      clock < closesAt,
  );
  const isCaptain = Boolean(captain && sameId(captain.participant, user._id));
  return {
    event: {
      id: String(event._id),
      eventCode: event.eventCode,
      title: event.title,
    },
    publication: presentPublication(publication),
    latestPublicationVersion: latestPublication.version,
    teamEntryId: String(ownEntry.entry),
    teamResult: teamResult ? presentRankedTeam(teamResult) : null,
    exclusionReason: excludedTeam?.exclusionReason || null,
    isCaptain,
    canAppeal: Boolean(
      teamResult &&
        isCaptain &&
        version === latestPublication.version &&
        appealWindowOpen &&
        !appeal,
    ),
    appealWindow: {
      firstPublishedAt: firstPublication?.publishedAt || null,
      closesAt,
      festivalClock: clock,
      open: appealWindowOpen,
    },
    appeal: appeal
      ? {
          criterion: appeal.criterion,
          grounds: appeal.grounds,
          status: appeal.status,
          challengedVersion: appeal.challengedVersion,
          submittedAt: appeal.submittedAt,
          decisions: appealDecisions.map((decision) => ({
            version: decision.decisionVersion,
            decision: decision.decision,
            reason: decision.reason,
            certifiedScore: decision.certifiedScore,
            festivalAt: decision.festivalAt,
          })),
        }
      : null,
  };
}

async function submitAppeal(eventId, input, user) {
  assertRole(user, "participant", "Only participants can submit appeals");
  assertId(eventId, "Event ID");
  assertBodyFields(input, ["entryId", "criterion", "grounds"], "appeal");
  assertId(input.entryId, "Entry ID");
  if (!Object.prototype.hasOwnProperty.call(CRITERIA, input.criterion)) {
    throw new ApiError(400, "Select Design, Execution, or Impact");
  }
  if (typeof input.grounds !== "string" || input.grounds.trim().length < 10) {
    throw new ApiError(400, "Appeal grounds must contain at least 10 characters");
  }
  if (input.grounds.trim().length > 2000) {
    throw new ApiError(400, "Appeal grounds cannot exceed 2,000 characters");
  }

  try {
    return await mongoose.connection.transaction(async (session) => {
      const settings = await lockFestivalClock(session);
      const event = await Event.findById(eventId).session(session);
      if (!event || event.status !== "published") {
        throw new ApiError(404, "Published competition was not found");
      }
      if (event.format !== "Competition") {
        throw new ApiError(409, "Workshops do not have competitive results");
      }
      await lockEvent(event, session);
      const latestPublication = await findLatestPublication(event._id, session);
      const firstPublication = await ResultPublication.findOne({
        event: event._id,
        version: 1,
      }).session(session);
      if (!latestPublication || !firstPublication) {
        throw new ApiError(409, "Results must be published before an appeal can be filed");
      }
      const closesAt = addAppealWindow(firstPublication.publishedAt);
      if (
        settings.festivalClock < firstPublication.publishedAt ||
        settings.festivalClock >= closesAt
      ) {
        throw new ApiError(409, "The 12-hour festival-time appeal window is closed");
      }
      const rankedTeam = latestPublication.rankings.find((team) =>
        sameId(team.entry, input.entryId),
      );
      if (!rankedTeam) {
        throw new ApiError(403, "Only a member of a ranked team can appeal");
      }
      const recordedCaptain = rankedTeam.rosterSnapshot.find(
        ({ isCaptain }) => isCaptain,
      );
      const entry = await EventEntry.findOne({
        _id: input.entryId,
        event: event._id,
        captain: user._id,
        status: "confirmed",
      }).session(session);
      if (
        !entry ||
        !recordedCaptain ||
        !sameId(recordedCaptain.participant, user._id)
      ) {
        throw new ApiError(403, "Only the recorded captain of this ranked team can appeal");
      }
      if (
        await Appeal.findOne({
          event: event._id,
          entry: entry._id,
        }).session(session)
      ) {
        throw new ApiError(409, "This team has already submitted its appeal");
      }
      const [appeal] = await Appeal.create(
        [
          {
            event: event._id,
            entry: entry._id,
            captain: user._id,
            criterion: input.criterion,
            grounds: input.grounds.trim(),
            challengedPublication: latestPublication._id,
            challengedVersion: latestPublication.version,
            challengedAverage: criterionValue(rankedTeam, input.criterion),
            firstPublishedAt: firstPublication.publishedAt,
            submittedAt: settings.festivalClock,
          },
        ],
        { session },
      );
      return {
        appeal: {
          id: String(appeal._id),
          criterion: appeal.criterion,
          challengedVersion: appeal.challengedVersion,
          submittedAt: appeal.submittedAt,
          status: appeal.status,
        },
        appealWindowClosesAt: closesAt,
      };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "This team has already submitted its appeal");
    }
    throw error;
  }
}

function latestByAppeal(decisions) {
  const latest = new Map();
  for (const decision of decisions) {
    const key = String(decision.appeal);
    const current = latest.get(key);
    if (!current || decision.decisionVersion > current.decisionVersion) {
      latest.set(key, decision);
    }
  }
  return latest;
}

function latestAcceptedByAppeal(decisions) {
  const accepted = new Map();
  for (const decision of decisions) {
    if (decision.decision === "accepted") {
      const key = String(decision.appeal);
      const current = accepted.get(key);
      if (!current || decision.decisionVersion > current.decisionVersion) {
        accepted.set(key, decision);
      }
    }
  }
  return accepted;
}

function findDecisionRequestReplay(decision, input, appealId) {
  if (
    !sameId(decision.appeal, appealId) ||
    decision.decision !== input.decision ||
    decision.reason !== input.reason.trim() ||
    (decision.certifiedScore ?? null) !== (input.certifiedScore ?? null) ||
    decision.reviewedPublicationVersion !== input.expectedPublicationVersion
  ) {
    throw new ApiError(409, "Idempotency key was already used for a different appeal decision");
  }
}

async function getAdminAppeals(filters = {}) {
  const filter = {};
  if (filters.eventId !== undefined) {
    assertId(filters.eventId, "Event ID");
    filter.event = filters.eventId;
  }
  const appeals = await Appeal.find(filter).sort({ submittedAt: -1 });
  if (!appeals.length) return { appeals: [] };
  const eventIds = [...new Set(appeals.map(({ event }) => String(event)))];
  const appealIds = appeals.map(({ _id }) => _id);
  const [events, publications, decisions, users] = await Promise.all([
    Event.find({ _id: { $in: eventIds } }).select("_id eventCode title"),
    ResultPublication.find({ event: { $in: eventIds } }).sort({
      event: 1,
      version: -1,
    }),
    AppealDecision.find({ appeal: { $in: appealIds } })
      .sort({ decisionVersion: -1 })
      .populate("decidedBy", "name email"),
    User.find({ _id: { $in: appeals.map(({ captain }) => captain) } }).select(
      "_id name email",
    ),
  ]);
  const eventById = new Map(events.map((event) => [String(event._id), event]));
  const latestPublicationByEvent = new Map();
  for (const publication of publications) {
    const key = String(publication.event);
    if (!latestPublicationByEvent.has(key)) {
      latestPublicationByEvent.set(key, publication);
    }
  }
  const decisionHistoryByAppeal = new Map();
  for (const decision of decisions) {
    const key = String(decision.appeal);
    const history = decisionHistoryByAppeal.get(key) || [];
    history.push(decision);
    decisionHistoryByAppeal.set(key, history);
  }
  const userById = new Map(users.map((user) => [String(user._id), user]));
  return {
    appeals: appeals.map((appeal) => {
      const latestPublication = latestPublicationByEvent.get(String(appeal.event));
      const history = decisionHistoryByAppeal.get(String(appeal._id)) || [];
      const latestDecision = latestByAppeal(history).get(String(appeal._id));
      const team = latestPublication?.rankings.find((item) =>
        sameId(item.entry, appeal.entry),
      );
      const event = eventById.get(String(appeal.event));
      const captain = userById.get(String(appeal.captain));
      return {
        id: String(appeal._id),
        event: event
          ? {
              id: String(event._id),
              eventCode: event.eventCode,
              title: event.title,
            }
          : null,
        entryId: String(appeal.entry),
        teamName: team?.teamName || "Team",
        captain: captain
          ? { name: captain.name, email: captain.email }
          : { name: "Former participant", email: "" },
        criterion: appeal.criterion,
        grounds: appeal.grounds,
        challengedVersion: appeal.challengedVersion,
        challengedAverage: decimalString(appeal.challengedAverage),
        submittedAt: appeal.submittedAt,
        status: appeal.status,
        currentPublicationVersion: latestPublication?.version ?? null,
        currentAverage: decimalString(
          team && criterionValue(team, appeal.criterion),
        ),
        needsFreshReview: appealNeedsFreshReview(
          latestPublication,
          latestDecision,
        ),
        decisionHistory: history.map((decision) => ({
          version: decision.decisionVersion,
          reviewedPublicationVersion: decision.reviewedPublicationVersion,
          decision: decision.decision,
          reason: decision.reason,
          certifiedScore: decision.certifiedScore,
          decidedBy: decision.decidedBy?.name || "Administrator",
          festivalAt: decision.festivalAt,
        })),
      };
    }),
  };
}

function sameDisplayedResult(left, right) {
  return Boolean(
    left &&
      right &&
      left.rank === right.rank &&
      ["designAverage", "executionAverage", "impactAverage", "weightedTotal"].every(
        (field) => decimalString(left[field]) === decimalString(right[field]),
      ),
  );
}

function changedResultRecipients(previousPublication, nextPublication) {
  const previousByEntry = new Map(
    previousPublication.rankings.map((team) => [String(team.entry), team]),
  );
  const changedEntries = nextPublication.rankings.filter(
    (team) => !sameDisplayedResult(previousByEntry.get(String(team.entry)), team),
  );
  const recipients = new Map();
  for (const team of changedEntries) {
    for (const member of team.rosterSnapshot) {
      recipients.set(String(member.participant), {
        participant: member.participant,
        entry: team.entry,
        team: team.team,
        teamName: team.teamName,
      });
    }
  }
  return recipients;
}

async function createAppealDecisionNotifications(
  event,
  appeal,
  decision,
  previousPublication,
  nextPublication,
  settings,
  session,
) {
  const recipients = changedResultRecipients(previousPublication, nextPublication);
  const appellantTeam = previousPublication.rankings.find((team) =>
    sameId(team.entry, appeal.entry),
  );
  if (appellantTeam) {
    for (const member of appellantTeam.rosterSnapshot) {
      if (sameId(member.participant, appeal.captain)) {
        recipients.set(String(member.participant), {
          participant: member.participant,
          entry: appellantTeam.entry,
          team: appellantTeam.team,
          teamName: appellantTeam.teamName,
        });
      }
    }
  }
  const notifications = [...recipients.values()].map((recipient) => ({
    recipient: recipient.participant,
    event: event._id,
    eventCode: event.eventCode,
    action: "appeal_decided",
    entry: recipient.entry,
    team: recipient.team,
    teamName: recipient.teamName,
    actor: decision.decidedBy,
    reason: decision.reason.slice(0, 500),
    dedupeKey: `appeal-decided:${String(decision._id)}:${String(recipient.participant)}`,
    createdAt: settings.festivalClock,
    updatedAt: settings.festivalClock,
  }));
  if (notifications.length) await Notification.create(notifications, { session });
}

async function decideAppeal(appealId, input, user) {
  assertRole(user, "admin", "Only administrators can decide appeals");
  assertId(appealId, "Appeal ID");
  assertBodyFields(
    input,
    [
      "decision",
      "reason",
      "certifiedScore",
      "expectedPublicationVersion",
      "idempotencyKey",
    ],
    "appeal decision",
  );
  if (!["accepted", "rejected"].includes(input.decision)) {
    throw new ApiError(400, "Decision must be accepted or rejected");
  }
  if (typeof input.reason !== "string" || input.reason.trim().length < 5) {
    throw new ApiError(400, "Decision reasons must contain at least five characters");
  }
  if (input.reason.trim().length > 2000) {
    throw new ApiError(400, "Decision reasons cannot exceed 2,000 characters");
  }
  const expectedPublicationVersion = positiveVersion(
    input.expectedPublicationVersion,
    "Expected publication version",
  );
  const idempotencyKey =
    typeof input.idempotencyKey === "string" ? input.idempotencyKey.trim() : "";
  if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
    throw new ApiError(400, "A valid idempotency key is required");
  }
  if (
    input.decision === "accepted" &&
    (!Number.isInteger(input.certifiedScore) ||
      input.certifiedScore < 0 ||
      input.certifiedScore > 100)
  ) {
    throw new ApiError(400, "Accepted appeals require a certified whole score from 0 to 100");
  }
  if (input.decision === "rejected" && input.certifiedScore !== undefined) {
    throw new ApiError(400, "Rejected appeals cannot include a certified score");
  }

  try {
    return await mongoose.connection.transaction(async (session) => {
      const replay = await AppealDecision.findOne({
        decidedBy: user._id,
        idempotencyKey,
      }).session(session);
      if (replay) {
        findDecisionRequestReplay(replay, {
          ...input,
          reason: input.reason,
          expectedPublicationVersion,
        }, appealId);
        const generatedPublication = await ResultPublication.findOne({
          triggeredByAppealDecision: replay._id,
        }).session(session);
        return {
          decision: {
            id: String(replay._id),
            decision: replay.decision,
            reason: replay.reason,
            festivalAt: replay.festivalAt,
          },
          publication: generatedPublication
            ? presentPublication(generatedPublication)
            : null,
          replayed: true,
        };
      }

      const settings = await lockFestivalClock(session);
      const appeal = await Appeal.findById(appealId).session(session);
      if (!appeal) throw new ApiError(404, "Appeal was not found");
      const event = await Event.findById(appeal.event).session(session);
      if (!event || event.format !== "Competition") {
        throw new ApiError(404, "Competition was not found");
      }
      await lockEvent(event, session);
      const latestPublication = await findLatestPublication(event._id, session);
      if (!latestPublication) throw new ApiError(409, "Published results were not found");

      const priorDecisions = await AppealDecision.find({ appeal: appeal._id })
        .sort({ decisionVersion: -1 })
        .session(session);
      const priorDecision = priorDecisions[0];
      if (
        priorDecision &&
        (priorDecision.reviewedPublicationVersion === latestPublication.version ||
          decisionIsFulfilled(priorDecision, latestPublication))
      ) {
        throw new ApiError(409, "This appeal has already been decided for the current ranking");
      }

      if (expectedPublicationVersion !== latestPublication.version) {
        if (appeal.status !== "needs_review") {
          appeal.status = "needs_review";
          await appeal.save({ session });
        }
        return {
          needsFreshReview: true,
          currentPublicationVersion: latestPublication.version,
          appealId: String(appeal._id),
          message: "The ranking changed. Review the current publication before deciding this appeal.",
        };
      }

      const currentTeam = latestPublication.rankings.find((team) =>
        sameId(team.entry, appeal.entry),
      );
      if (!currentTeam) {
        throw new ApiError(409, "The appealed team is not ranked in the current publication");
      }
      const currentAverage = criterionValue(currentTeam, appeal.criterion);
      if (
        input.decision === "accepted" &&
        Number(decimalString(currentAverage)) === input.certifiedScore
      ) {
        throw new ApiError(400, "Certified score must differ from the current criterion average");
      }

      const decisionVersion = priorDecision
        ? priorDecision.decisionVersion + 1
        : 1;
      const [decision] = await AppealDecision.create(
        [
          {
            appeal: appeal._id,
            decisionVersion,
            reviewedPublication: latestPublication._id,
            reviewedPublicationVersion: latestPublication.version,
            decision: input.decision,
            reason: input.reason.trim(),
            challengedAverage: currentAverage,
            certifiedScore:
              input.decision === "accepted" ? input.certifiedScore : null,
            decidedBy: user._id,
            festivalAt: settings.festivalClock,
            idempotencyKey,
          },
        ],
        { session },
      );

      let nextPublication = null;
      if (input.decision === "accepted") {
        const calculated = await rankingService.calculateEventRankings(
          event._id,
          session,
        );
        const eventAppeals = await Appeal.find({ event: event._id }).session(session);
        const allDecisions = await AppealDecision.find({
          appeal: { $in: eventAppeals.map(({ _id }) => _id) },
        })
          .sort({ decisionVersion: 1 })
          .session(session);
        const acceptedDecisions = latestAcceptedByAppeal(allDecisions);
        const appealById = new Map(
          eventAppeals.map((item) => [String(item._id), item]),
        );
        for (const acceptedDecision of acceptedDecisions.values()) {
          const acceptedAppeal = appealById.get(String(acceptedDecision.appeal));
          const candidate = calculated.rankingCandidates.find((team) =>
            sameId(team.entry, acceptedAppeal?.entry),
          );
          if (!candidate || !acceptedAppeal) {
            throw new ApiError(409, "An accepted appeal no longer references a qualified team");
          }
          rankingService.applyCertifiedCriterionScore(
            candidate,
            acceptedAppeal.criterion,
            acceptedDecision.certifiedScore,
          );
        }
        const rankings = rankingService.calculateRankings(
          calculated.rankingCandidates,
        );
        const [publication] = await ResultPublication.create(
          [
            {
              event: event._id,
              eventCode: event.eventCode,
              version: latestPublication.version + 1,
              publishedBy: user._id,
              publishedAt: settings.festivalClock,
              rankings,
              excludedTeams: calculated.excludedTeams,
              supersedes: latestPublication._id,
              triggeredByAppealDecision: decision._id,
            },
          ],
          { session },
        );
        nextPublication = publication;
        const notices = addPublicationNotifications(event, publication, user._id);
        if (notices.length) await Notification.create(notices, { session });
      }

      appeal.status = input.decision;
      await appeal.save({ session });
      await AuditRecord.create(
        [
          {
            event: event._id,
            eventCode: event.eventCode,
            action: "appeal_decided",
            actorType: "user",
            actor: user._id,
            festivalAt: settings.festivalClock,
            relatedModel: "AppealDecision",
            relatedRecord: decision._id,
            before: {
              publicationVersion: latestPublication.version,
              challengedAverage: decimalString(currentAverage),
            },
            after: {
              decision: decision.decision,
              reason: decision.reason,
              certifiedScore: decision.certifiedScore,
              publicationVersion: nextPublication?.version ?? latestPublication.version,
            },
            idempotencyKey: `appeal-decision:${String(appeal._id)}:${decisionVersion}`,
          },
        ],
        { session },
      );
      await createAppealDecisionNotifications(
        event,
        appeal,
        decision,
        latestPublication,
        nextPublication || latestPublication,
        settings,
        session,
      );
      return {
        decision: {
          id: String(decision._id),
          decision: decision.decision,
          reason: decision.reason,
          festivalAt: decision.festivalAt,
        },
        publication: nextPublication
          ? presentPublication(nextPublication)
          : null,
        replayed: false,
      };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(409, "This appeal decision was submitted concurrently; reload and retry");
    }
    throw error;
  }
}

module.exports = {
  decideAppeal,
  getAdminAppeals,
  getMyResults,
  getPublicResults,
  listPublishedCompetitions,
  publishResults,
  submitAppeal,
};
