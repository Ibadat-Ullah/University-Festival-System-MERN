const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const Appeal = require("../src/models/Appeal");
const AppealDecision = require("../src/models/AppealDecision");
const AuditRecord = require("../src/models/AuditRecord");
const Event = require("../src/models/Event");
const EventEntry = require("../src/models/EventEntry");
const FestivalSettings = require("../src/models/FestivalSettings");
const Notification = require("../src/models/Notification");
const ResultPublication = require("../src/models/ResultPublication");
const User = require("../src/models/User");
const rankingService = require("../src/services/rankingService");
const resultsService = require("../src/services/resultsService");

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function query(resolve) {
  let sortFields = null;
  return {
    session() {
      return this;
    },
    select() {
      return this;
    },
    sort(fields) {
      sortFields = fields;
      return this;
    },
    populate() {
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve()
        .then(() => (typeof resolve === "function" ? resolve() : resolve))
        .then((result) => {
          if (!Array.isArray(result) || !sortFields) return result;
          const sortEntries = Object.entries(sortFields);
          return [...result].sort((left, right) => {
            for (const [field, direction] of sortEntries) {
              const leftValue = left[field];
              const rightValue = right[field];
              const normalizedLeft =
                leftValue instanceof mongoose.Types.ObjectId
                  ? String(leftValue)
                  : leftValue instanceof Date
                    ? leftValue.getTime()
                    : leftValue;
              const normalizedRight =
                rightValue instanceof mongoose.Types.ObjectId
                  ? String(rightValue)
                  : rightValue instanceof Date
                    ? rightValue.getTime()
                    : rightValue;
              if (normalizedLeft === normalizedRight) continue;
              return (normalizedLeft < normalizedRight ? -1 : 1) * direction;
            }
            return 0;
          });
        })
        .then(onFulfilled, onRejected);
    },
  };
}

function member(name, isCaptain = false) {
  return {
    participant: new mongoose.Types.ObjectId(),
    name,
    isCaptain,
  };
}

function makeCandidate(entryId, teamName, rosterSnapshot, scores, originalOrder) {
  const entry = {
    _id: entryId,
    team: new mongoose.Types.ObjectId(),
    teamName,
    captainSnapshot: { name: rosterSnapshot[0].name },
  };
  return rankingService.makeRankedTeam(
    entry,
    rosterSnapshot,
    scores,
    originalOrder,
    new Date(`2027-06-01T10:0${originalOrder}:00.000Z`),
  );
}

function createState() {
  const owner = { _id: new mongoose.Types.ObjectId(), role: "organizer" };
  const otherOrganizer = { _id: new mongoose.Types.ObjectId(), role: "organizer" };
  const admin = {
    _id: new mongoose.Types.ObjectId(),
    role: "admin",
    name: "Administrator",
    email: "admin@example.test",
  };
  const captain = {
    _id: new mongoose.Types.ObjectId(),
    role: "participant",
    name: "Team Captain",
    email: "captain@example.test",
  };
  const secondCaptain = {
    _id: new mongoose.Types.ObjectId(),
    role: "participant",
    name: "Second Captain",
    email: "second@example.test",
  };
  const event = {
    _id: new mongoose.Types.ObjectId(),
    eventCode: "RSLT01",
    title: "Innovation Competition",
    format: "Competition",
    status: "published",
    programState: "scheduled",
    attendanceState: "final",
    scheduleVersion: 1,
    judgeAssignmentVersion: 3,
    createdBy: owner._id,
    endsAt: new Date("2027-06-01T00:00:00.000Z"),
  };
  const captainRoster = [
    { participant: captain._id, name: captain.name, isCaptain: true },
    member("Captain teammate"),
  ];
  const secondRoster = [
    { participant: secondCaptain._id, name: secondCaptain.name, isCaptain: true },
    member("Second teammate"),
  ];
  const entry = {
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    captain: captain._id,
    status: "confirmed",
  };
  const secondEntry = {
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    captain: secondCaptain._id,
    status: "confirmed",
  };
  const candidates = [
    makeCandidate(
      entry._id,
      "Team Alpha",
      captainRoster,
      [
        { design: 70, execution: 60, impact: 50 },
        { design: 70, execution: 60, impact: 50 },
        { design: 70, execution: 60, impact: 50 },
      ],
      0,
    ),
    makeCandidate(
      secondEntry._id,
      "Team Beta",
      secondRoster,
      [
        { design: 65, execution: 60, impact: 60 },
        { design: 65, execution: 60, impact: 60 },
        { design: 65, execution: 60, impact: 60 },
      ],
      1,
    ),
  ];
  const publishedAt = new Date("2027-06-01T10:00:00.000Z");
  return {
    owner,
    otherOrganizer,
    admin,
    captain,
    secondCaptain,
    event,
    entry,
    secondEntry,
    settings: {
      _id: new mongoose.Types.ObjectId(),
      festivalClock: new Date("2027-06-01T10:00:00.000Z"),
      registrationLockVersion: 0,
    },
    candidates,
    publications: [],
    appeals: [],
    decisions: [],
    notifications: [],
    audits: [],
    publishedAt,
  };
}

const originals = {
  appealFind: Appeal.find,
  appealFindById: Appeal.findById,
  appealFindOne: Appeal.findOne,
  appealCreate: Appeal.create,
  appealDecisionFind: AppealDecision.find,
  appealDecisionFindOne: AppealDecision.findOne,
  appealDecisionCreate: AppealDecision.create,
  auditCreate: AuditRecord.create,
  eventFind: Event.find,
  eventFindById: Event.findById,
  eventUpdateOne: Event.updateOne,
  entryFindOne: EventEntry.findOne,
  settingsFindOne: FestivalSettings.findOne,
  settingsFindOneAndUpdate: FestivalSettings.findOneAndUpdate,
  notificationCreate: Notification.create,
  publicationFind: ResultPublication.find,
  publicationFindOne: ResultPublication.findOne,
  publicationCreate: ResultPublication.create,
  userFind: User.find,
  transaction: mongoose.connection.transaction,
  calculateEventRankings: rankingService.calculateEventRankings,
};

let state;

function idsMatch(condition, id) {
  if (condition?.$in) return condition.$in.some((value) => sameId(value, id));
  return condition === undefined || sameId(condition, id);
}

function copyCandidate(candidate) {
  return {
    ...candidate,
    rosterSnapshot: candidate.rosterSnapshot.map((memberSnapshot) => ({
      ...memberSnapshot,
    })),
  };
}

test.before(() => {
  Appeal.find = (filter = {}) =>
    query(() =>
      state.appeals.filter(
        (appeal) =>
          idsMatch(filter.event, appeal.event) &&
          idsMatch(filter._id, appeal._id),
      ),
    );
  Appeal.findById = (id) =>
    query(() => state.appeals.find((appeal) => sameId(appeal._id, id)) || null);
  Appeal.findOne = (filter) =>
    query(
      () =>
        state.appeals.find(
          (appeal) =>
            idsMatch(filter.event, appeal.event) &&
            idsMatch(filter.entry, appeal.entry),
        ) || null,
    );
  Appeal.create = async (documents) => {
    const created = documents.map((document) => {
      const appeal = {
        ...document,
        _id: new mongoose.Types.ObjectId(),
        status: "submitted",
        async save() {
          return this;
        },
      };
      state.appeals.push(appeal);
      return appeal;
    });
    return created;
  };
  AppealDecision.find = (filter = {}) =>
    query(() =>
      state.decisions.filter((decision) =>
        idsMatch(filter.appeal, decision.appeal),
      ),
    );
  AppealDecision.findOne = (filter) =>
    query(
      () =>
        state.decisions.find(
          (decision) =>
            idsMatch(filter.decidedBy, decision.decidedBy) &&
            filter.idempotencyKey === decision.idempotencyKey,
        ) || null,
    );
  AppealDecision.create = async (documents) => {
    const created = documents.map((document) => ({
      ...document,
      _id: new mongoose.Types.ObjectId(),
    }));
    state.decisions.push(...created);
    return created;
  };
  AuditRecord.create = async (documents) => {
    state.audits.push(...documents);
    return documents;
  };
  Event.find = (filter = {}) =>
    query(() =>
      [state.event].filter((event) => idsMatch(filter._id, event._id)),
    );
  Event.findById = (id) =>
    query(() => (sameId(state.event._id, id) ? state.event : null));
  Event.updateOne = async (filter, update) => {
    if (
      !sameId(filter._id, state.event._id) ||
      filter.status !== state.event.status ||
      filter.programState !== state.event.programState ||
      filter.attendanceState !== state.event.attendanceState ||
      filter.scheduleVersion !== state.event.scheduleVersion ||
      filter.judgeAssignmentVersion !== state.event.judgeAssignmentVersion
    ) {
      return { matchedCount: 0 };
    }
    state.event.registrationLockVersion =
      (state.event.registrationLockVersion || 0) +
      update.$inc.registrationLockVersion;
    return { matchedCount: 1 };
  };
  EventEntry.findOne = (filter) =>
    query(
      () =>
        [state.entry, state.secondEntry].find(
          (entry) =>
            sameId(filter._id, entry._id) &&
            sameId(filter.event, entry.event) &&
            sameId(filter.captain, entry.captain) &&
            filter.status === entry.status,
        ) || null,
    );
  FestivalSettings.findOne = () => query(() => state.settings);
  FestivalSettings.findOneAndUpdate = async (_filter, update) => {
    state.settings.registrationLockVersion +=
      update.$inc.registrationLockVersion;
    return state.settings;
  };
  Notification.create = async (documents) => {
    state.notifications.push(...documents);
    return documents;
  };
  ResultPublication.find = (filter = {}) =>
    query(() =>
      state.publications.filter((publication) =>
        idsMatch(filter.event, publication.event),
      ),
    );
  ResultPublication.findOne = (filter) =>
    query(() => {
      if (filter.triggeredByAppealDecision) {
        return (
          state.publications.find((publication) =>
            sameId(
              publication.triggeredByAppealDecision,
              filter.triggeredByAppealDecision,
            ),
          ) || null
        );
      }
      const candidates = state.publications.filter(
        (publication) =>
          sameId(publication.event, filter.event) &&
          (filter.version === undefined || publication.version === filter.version),
      );
      return candidates.sort((left, right) => right.version - left.version)[0] || null;
    });
  ResultPublication.create = async (documents) => {
    const created = documents.map((document) => ({
      ...document,
      _id: new mongoose.Types.ObjectId(),
    }));
    state.publications.push(...created);
    return created;
  };
  User.find = (filter = {}) =>
    query(() =>
      [state.captain, state.secondCaptain, state.admin].filter((user) =>
        filter._id?.$in?.some((id) => sameId(id, user._id)),
      ),
    );
  mongoose.connection.transaction = (operation) =>
    operation({ testTransaction: true });
  rankingService.calculateEventRankings = async () => {
    const rankingCandidates = state.candidates.map(copyCandidate);
    return {
      event: state.event,
      rankingCandidates,
      rankings: rankingService.calculateRankings(rankingCandidates),
      excludedTeams: [],
    };
  };
});

test.beforeEach(() => {
  state = createState();
});

test.after(() => {
  Appeal.find = originals.appealFind;
  Appeal.findById = originals.appealFindById;
  Appeal.findOne = originals.appealFindOne;
  Appeal.create = originals.appealCreate;
  AppealDecision.find = originals.appealDecisionFind;
  AppealDecision.findOne = originals.appealDecisionFindOne;
  AppealDecision.create = originals.appealDecisionCreate;
  AuditRecord.create = originals.auditCreate;
  Event.find = originals.eventFind;
  Event.findById = originals.eventFindById;
  Event.updateOne = originals.eventUpdateOne;
  EventEntry.findOne = originals.entryFindOne;
  FestivalSettings.findOne = originals.settingsFindOne;
  FestivalSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
  Notification.create = originals.notificationCreate;
  ResultPublication.find = originals.publicationFind;
  ResultPublication.findOne = originals.publicationFindOne;
  ResultPublication.create = originals.publicationCreate;
  User.find = originals.userFind;
  mongoose.connection.transaction = originals.transaction;
  rankingService.calculateEventRankings = originals.calculateEventRankings;
});

async function publishFirstVersion() {
  return resultsService.publishResults(state.event._id, state.owner);
}

async function submitCaptainAppeal(criterion = "Design") {
  return resultsService.submitAppeal(
    state.event._id,
    {
      entryId: String(state.entry._id),
      criterion,
      grounds: "The submitted evidence supports a different score.",
    },
    state.captain,
  );
}

function decisionInput(decision, values = {}) {
  return {
    decision,
    reason: values.reason || "Reviewed evidence and scoring record.",
    ...(decision === "accepted" ? { certifiedScore: values.certifiedScore ?? 95 } : {}),
    expectedPublicationVersion: values.expectedPublicationVersion || 1,
    idempotencyKey: values.idempotencyKey || "appeal-decision-key-001",
  };
}

test("only the event owner may publish the first version and all ranked members are notified", async () => {
  await assert.rejects(
    resultsService.publishResults(state.event._id, state.otherOrganizer),
    { statusCode: 403 },
  );
  const result = await publishFirstVersion();

  assert.equal(result.publication.version, 1);
  assert.equal(state.publications.length, 1);
  assert.equal(state.publications[0].publishedBy, state.owner._id);
  assert.equal(state.notifications.filter(({ action }) => action === "results_published").length, 4);
  assert.equal(state.audits[0].action, "results_published");
  await assert.rejects(publishFirstVersion(), { statusCode: 409 });
});

test("publication requires at least one qualified team", async () => {
  state.candidates = [];
  await assert.rejects(publishFirstVersion(), {
    statusCode: 409,
    message: "At least one team must qualify before results can be published",
  });
  assert.equal(state.publications.length, 0);
  assert.equal(state.notifications.length, 0);
});

test("captain appeals use the first publication's exclusive 12-hour festival window", async () => {
  await publishFirstVersion();
  state.settings.festivalClock = new Date(
    state.publishedAt.getTime() + 12 * 60 * 60 * 1000 - 60 * 1000,
  );
  const acceptedWindowAppeal = await submitCaptainAppeal();
  assert.equal(acceptedWindowAppeal.appeal.status, "submitted");
  assert.equal(state.appeals[0].challengedVersion, 1);
  assert.equal(state.appeals[0].firstPublishedAt.getTime(), state.publishedAt.getTime());
  await assert.rejects(submitCaptainAppeal("Execution"), { statusCode: 409 });
  state.publications.push({
    ...state.publications[0],
    _id: new mongoose.Types.ObjectId(),
    version: 2,
    supersedes: state.publications[0]._id,
    publishedAt: new Date(state.publishedAt.getTime() + 60 * 60 * 1000),
  });

  state.settings.festivalClock = new Date(
    state.publishedAt.getTime() + 12 * 60 * 60 * 1000,
  );
  await assert.rejects(
    resultsService.submitAppeal(
      state.event._id,
      {
        entryId: String(state.secondEntry._id),
        criterion: "Impact",
        grounds: "The evidence justifies a different assessment.",
      },
      state.secondCaptain,
    ),
    { statusCode: 409, message: "The 12-hour festival-time appeal window is closed" },
  );
});

test("only the recorded captain of a ranked team can appeal", async () => {
  await publishFirstVersion();
  await assert.rejects(
    resultsService.submitAppeal(
      state.event._id,
      {
        entryId: String(state.entry._id),
        criterion: "Design",
        grounds: "The evidence justifies a different assessment.",
      },
      state.secondCaptain,
    ),
    { statusCode: 403 },
  );
  await assert.rejects(
    resultsService.submitAppeal(
      state.event._id,
      {
        entryId: String(state.entry._id),
        criterion: "NotARealCriterion",
        grounds: "The evidence justifies a different assessment.",
      },
      state.captain,
    ),
    { statusCode: 400 },
  );
});

test("a superseded publication requires an explicit fresh review before a decision", async () => {
  await publishFirstVersion();
  await submitCaptainAppeal();
  const previous = state.publications[0];
  state.publications.push({
    ...previous,
    _id: new mongoose.Types.ObjectId(),
    version: 2,
    supersedes: previous._id,
    publishedAt: new Date(state.publishedAt.getTime() + 60 * 60 * 1000),
  });

  const stale = await resultsService.decideAppeal(
    state.appeals[0]._id,
    decisionInput("rejected", { expectedPublicationVersion: 1 }),
    state.admin,
  );
  assert.equal(stale.needsFreshReview, true);
  assert.equal(stale.currentPublicationVersion, 2);
  assert.equal(state.appeals[0].status, "needs_review");
  assert.equal(state.decisions.length, 0);

  const reviewed = await resultsService.decideAppeal(
    state.appeals[0]._id,
    decisionInput("rejected", {
      expectedPublicationVersion: 2,
      idempotencyKey: "appeal-decision-key-002",
    }),
    state.admin,
  );
  assert.equal(reviewed.decision.decision, "rejected");
  assert.equal(state.decisions[0].reviewedPublicationVersion, 2);
});

test("rejection preserves rankings and notifies the appellant", async () => {
  await publishFirstVersion();
  await submitCaptainAppeal();
  const priorPublication = state.publications[0];
  state.settings.festivalClock = new Date(
    state.publishedAt.getTime() + 13 * 60 * 60 * 1000,
  );
  const result = await resultsService.decideAppeal(
    state.appeals[0]._id,
    decisionInput("rejected"),
    state.admin,
  );

  assert.equal(result.publication, null);
  assert.equal(state.publications.length, 1);
  assert.equal(state.appeals[0].status, "rejected");
  assert.equal(
    state.notifications.filter(({ action }) => action === "appeal_decided").length,
    1,
  );
  const replay = await resultsService.decideAppeal(
    state.appeals[0]._id,
    decisionInput("rejected"),
    state.admin,
  );
  assert.equal(replay.replayed, true);
  assert.equal(state.decisions.length, 1);
  assert.equal(
    state.publications[0].rankings[0].entry,
    priorPublication.rankings[0].entry,
  );
  await assert.rejects(
    resultsService.decideAppeal(
      state.appeals[0]._id,
      decisionInput("rejected", { idempotencyKey: "appeal-decision-key-002" }),
      state.admin,
    ),
    { statusCode: 409 },
  );
});

test("acceptance certifies a different score and publishes a complete new ranking version", async () => {
  await publishFirstVersion();
  await submitCaptainAppeal();
  const firstPublication = state.publications[0];
  const result = await resultsService.decideAppeal(
    state.appeals[0]._id,
    decisionInput("accepted", { certifiedScore: 100 }),
    state.admin,
  );

  assert.equal(result.publication.version, 2);
  assert.equal(state.publications.length, 2);
  assert.equal(state.publications[0], firstPublication);
  assert.equal(state.publications[1].supersedes, firstPublication._id);
  assert.equal(
    state.publications[1].triggeredByAppealDecision,
    state.decisions[0]._id,
  );
  assert.equal(state.publications[1].rankings.length, 2);
  const correctedTeam = state.publications[1].rankings.find((team) =>
    sameId(team.entry, state.entry._id),
  );
  assert.equal(correctedTeam.designAverage.toString(), "100.00");
  assert.equal(state.appeals[0].status, "accepted");
  assert.equal(
    state.notifications.filter(({ action }) => action === "results_published").length,
    8,
  );
  assert.equal(
    state.notifications.filter(({ action }) => action === "appeal_decided").length,
    4,
  );
  assert.ok(
    state.notifications.some(
      ({ action, recipient }) =>
        action === "appeal_decided" && sameId(recipient, state.captain._id),
    ),
  );
  await assert.rejects(
    resultsService.decideAppeal(
      state.appeals[0]._id,
      decisionInput("accepted", {
        certifiedScore: 80,
        idempotencyKey: "appeal-decision-key-002",
      }),
      state.admin,
    ),
    { statusCode: 409 },
  );
});

test("accepted appeals reject unchanged or fractional certified scores", async () => {
  await publishFirstVersion();
  await submitCaptainAppeal();
  await assert.rejects(
    resultsService.decideAppeal(
      state.appeals[0]._id,
      decisionInput("accepted", { certifiedScore: 70 }),
      state.admin,
    ),
    { statusCode: 400, message: "Certified score must differ from the current criterion average" },
  );
  await assert.rejects(
    resultsService.decideAppeal(
      state.appeals[0]._id,
      decisionInput("accepted", {
        certifiedScore: 70.5,
        idempotencyKey: "appeal-decision-key-002",
      }),
      state.admin,
    ),
    { statusCode: 400 },
  );
});

test("personal and public result reads reveal only published scores and a participant's own team", async () => {
  await publishFirstVersion();
  state.publications.push({
    ...state.publications[0],
    _id: new mongoose.Types.ObjectId(),
    version: 2,
    supersedes: state.publications[0]._id,
    publishedAt: new Date(state.publishedAt.getTime() + 60 * 60 * 1000),
  });
  const catalog = await resultsService.listPublishedCompetitions();
  const publicResults = await resultsService.getPublicResults(state.event._id, 1);
  const personal = await resultsService.getMyResults(
    state.event._id,
    1,
    state.captain,
  );

  assert.equal(catalog.competitions.length, 1);
  assert.equal(catalog.competitions[0].latestVersion, 2);
  assert.equal(publicResults.publication.version, 1);
  assert.equal("rosterSnapshot" in publicResults.publication.rankings[0], false);
  assert.equal("excludedTeams" in publicResults.publication, false);
  assert.equal(personal.teamResult.teamName, "Team Alpha");
  assert.equal(personal.teamEntryId, String(state.entry._id));
  assert.equal(personal.isCaptain, true);
});
