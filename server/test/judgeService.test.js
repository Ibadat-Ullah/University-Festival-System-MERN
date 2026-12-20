const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const AttendanceRecord = require("../src/models/AttendanceRecord");
const AuditRecord = require("../src/models/AuditRecord");
const Event = require("../src/models/Event");
const EventEntry = require("../src/models/EventEntry");
const EventJudgeAssignment = require("../src/models/EventJudgeAssignment");
const EvaluationSubmission = require("../src/models/EvaluationSubmission");
const FestivalSettings = require("../src/models/FestivalSettings");
const Invoice = require("../src/models/Invoice");
const JudgeEvaluation = require("../src/models/JudgeEvaluation");
const User = require("../src/models/User");
const judgeService = require("../src/services/judgeService");

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function query(resolve) {
  let populateJudge = false;
  return {
    session() {
      return this;
    },
    select() {
      return this;
    },
    sort() {
      return this;
    },
    populate() {
      populateJudge = true;
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve()
        .then(resolve)
        .then((result) =>
          populateJudge
            ? result.map((assignment) => ({
                ...assignment,
                judge: state.users.find((user) =>
                  sameId(user, assignment.judge),
                ),
              }))
            : result,
        )
        .then(onFulfilled, onRejected);
    },
  };
}

function includesId(ids, value) {
  return !ids || ids.some((id) => sameId(id, value));
}

const originals = {
  attendanceFind: AttendanceRecord.find,
  auditCreate: AuditRecord.create,
  eventFind: Event.find,
  eventFindById: Event.findById,
  eventUpdateOne: Event.updateOne,
  entryFind: EventEntry.find,
  assignmentFind: EventJudgeAssignment.find,
  assignmentCreate: EventJudgeAssignment.create,
  assignmentUpdateOne: EventJudgeAssignment.updateOne,
  submissionExists: EvaluationSubmission.exists,
  settingsFindOne: FestivalSettings.findOne,
  settingsFindOneAndUpdate: FestivalSettings.findOneAndUpdate,
  invoiceFind: Invoice.find,
  evaluationFind: JudgeEvaluation.find,
  evaluationExists: JudgeEvaluation.exists,
  evaluationDeleteMany: JudgeEvaluation.deleteMany,
  userFind: User.find,
  userUpdateOne: User.updateOne,
  transaction: mongoose.connection.transaction,
};

let state;

function createState() {
  const organizer = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Organizer",
    email: "organizer@example.test",
    password: "example-password",
    role: "organizer",
  });
  const judges = Array.from({ length: 4 }, (_, index) =>
    new User({
      _id: new mongoose.Types.ObjectId(),
      name: `Judge ${index + 1}`,
      email: `judge${index + 1}@example.test`,
      password: "example-password",
      role: "judge",
    }),
  );
  const event = new Event({
    _id: new mongoose.Types.ObjectId(),
    eventCode: "COMP001",
    title: "Innovation Competition",
    description: "A judged competition",
    format: "Competition",
    startsAt: new Date("2027-06-10T04:00:00.000Z"),
    endsAt: new Date("2027-06-11T04:00:00.000Z"),
    venue: "Lab",
    capacity: 10,
    feePkr: 100,
    status: "published",
    createdBy: organizer._id,
    festival: new mongoose.Types.ObjectId(),
  });
  const settings = {
    _id: new mongoose.Types.ObjectId(),
    festivalClock: new Date("2027-06-23T07:00:00.000Z"),
    registrationLockVersion: 0,
  };
  return {
    organizer,
    judges,
    users: [organizer, ...judges],
    event,
    settings,
    assignments: [],
    audits: [],
    overlaps: [],
    submitted: false,
    attendance: [],
    entries: [],
    invoices: [],
    evaluations: [],
  };
}

test.before(() => {
  Event.findById = (id) =>
    query(() => (sameId(state.event, id) ? state.event : null));
  Event.find = (filter) =>
    query(() => {
      const availableEvents = [state.event, ...state.overlaps];
      if (filter._id?.$in) {
        return availableEvents.filter(
          (event) =>
            includesId(filter._id.$in, event._id) &&
            (!filter.format || event.format === filter.format) &&
            filter.status?.$ne !== event.status,
        );
      }
      return state.overlaps.filter(
        (event) =>
          !sameId(event, filter._id?.$ne) &&
          event.programState === filter.programState &&
          event.status !== "cancelled" &&
          event.programDay === filter.programDay &&
          event.sessionStartsAt < filter.sessionStartsAt.$lt &&
          event.sessionEndsAt > filter.sessionEndsAt.$gt,
      );
    });
  Event.updateOne = async (filter, update) => {
    const versionMatches = filter.$or
      ? filter.$or.some((condition) =>
          condition.judgeAssignmentVersion?.$exists === false
            ? !state.event.judgeAssignmentVersion
            : (state.event.judgeAssignmentVersion || 0) ===
              condition.judgeAssignmentVersion,
        )
      : filter.judgeAssignmentVersion === undefined ||
        (state.event.judgeAssignmentVersion || 0) ===
          filter.judgeAssignmentVersion;
    const matches =
      sameId(state.event, filter._id) &&
      (!filter.createdBy || sameId(state.event.createdBy, filter.createdBy)) &&
      (!filter.status || state.event.status === filter.status) &&
      (!filter.scheduleVersion ||
        state.event.scheduleVersion === filter.scheduleVersion) &&
      (!filter.attendanceState ||
        state.event.attendanceState === filter.attendanceState) &&
      versionMatches;
    if (!matches) return { matchedCount: 0 };
    if (update.$inc.registrationLockVersion) {
      state.event.registrationLockVersion =
        (state.event.registrationLockVersion || 0) +
        update.$inc.registrationLockVersion;
    }
    if (update.$inc.judgeAssignmentVersion) {
      state.event.judgeAssignmentVersion =
        (state.event.judgeAssignmentVersion || 0) +
        update.$inc.judgeAssignmentVersion;
    }
    return { matchedCount: 1 };
  };
  EventEntry.find = (filter) =>
    query(() =>
      state.entries.filter(
        (entry) =>
          includesId(filter._id?.$in, entry._id) &&
          (!filter.status || entry.status === filter.status),
      ),
    );
  EventJudgeAssignment.find = (filter) =>
    query(() =>
      state.assignments.filter(
        (assignment) =>
          (!filter.event ||
            (filter.event.$in
              ? includesId(filter.event.$in, assignment.event)
              : sameId(filter.event, assignment.event))) &&
          (!filter.judge ||
            (filter.judge.$in
              ? includesId(filter.judge.$in, assignment.judge)
              : sameId(filter.judge, assignment.judge))) &&
          (!filter.state || assignment.state === filter.state),
      ),
    );
  EventJudgeAssignment.create = async (records) => {
    const created = records.map((record) => ({
      ...record,
      state: "active",
      _id: new mongoose.Types.ObjectId(),
    }));
    state.assignments.push(...created);
    return created;
  };
  EventJudgeAssignment.updateOne = async (filter, update) => {
    const assignment = state.assignments.find(
      (item) => sameId(item, filter._id) && item.state === filter.state,
    );
    if (!assignment) return { matchedCount: 0 };
    Object.assign(assignment, update.$set);
    return { matchedCount: 1 };
  };
  EvaluationSubmission.exists = () =>
    query(() => (state.submitted ? { _id: new mongoose.Types.ObjectId() } : null));
  JudgeEvaluation.exists = () =>
    query(() => (state.submitted ? { _id: new mongoose.Types.ObjectId() } : null));
  FestivalSettings.findOne = () => query(() => state.settings);
  FestivalSettings.findOneAndUpdate = async (_filter, update) => {
    state.settings.registrationLockVersion += update.$inc.registrationLockVersion;
    return state.settings;
  };
  AuditRecord.create = async (records) => {
    state.audits.push(...records);
    return records;
  };
  User.find = (filter) =>
    query(() =>
      state.users.filter(
        (user) =>
          (!filter.role || user.role === filter.role) &&
          includesId(filter._id?.$in, user._id),
      ),
    );
  User.updateOne = async (filter, update) => {
    const user = state.users.find(
      (item) =>
        sameId(item, filter._id) &&
        (!filter.role || item.role === filter.role),
    );
    if (!user) return { matchedCount: 0 };
    user.registrationLockVersion =
      (user.registrationLockVersion || 0) +
      update.$inc.registrationLockVersion;
    return { matchedCount: 1 };
  };
  AttendanceRecord.find = (filter) =>
    query(() =>
      state.attendance.filter(
        (record) =>
          includesId(filter.event?.$in, record.event) &&
          (!filter.state || record.state === filter.state),
      ),
    );
  Invoice.find = (filter) =>
    query(() =>
      state.invoices.filter(
        (invoice) =>
          includesId(filter.entry?.$in, invoice.entry) &&
          (!filter.status || invoice.status === filter.status) &&
          (filter.balancePkr === undefined ||
            invoice.balancePkr === filter.balancePkr),
      ),
    );
  JudgeEvaluation.find = (filter) =>
    query(() =>
      state.evaluations.filter(
        (evaluation) =>
          sameId(evaluation.judge, filter.judge) &&
          includesId(filter.event?.$in, evaluation.event) &&
          includesId(filter.entry?.$in, evaluation.entry) &&
          includesId(filter.assignment?.$in, evaluation.assignment),
      ),
    );
  JudgeEvaluation.deleteMany = async (filter) => {
    const previousCount = state.evaluations.length;
    state.evaluations = state.evaluations.filter(
      (evaluation) =>
        !includesId(filter.assignment?.$in, evaluation.assignment) ||
        evaluation.latestSubmissionVersion !== filter.latestSubmissionVersion,
    );
    return { deletedCount: previousCount - state.evaluations.length };
  };
  mongoose.connection.transaction = (operation) =>
    operation({ mocked: true });
});

test.beforeEach(() => {
  state = createState();
});

test.after(() => {
  AttendanceRecord.find = originals.attendanceFind;
  AuditRecord.create = originals.auditCreate;
  Event.find = originals.eventFind;
  Event.findById = originals.eventFindById;
  Event.updateOne = originals.eventUpdateOne;
  EventEntry.find = originals.entryFind;
  EventJudgeAssignment.find = originals.assignmentFind;
  EventJudgeAssignment.create = originals.assignmentCreate;
  EventJudgeAssignment.updateOne = originals.assignmentUpdateOne;
  EvaluationSubmission.exists = originals.submissionExists;
  FestivalSettings.findOne = originals.settingsFindOne;
  FestivalSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
  Invoice.find = originals.invoiceFind;
  JudgeEvaluation.find = originals.evaluationFind;
  JudgeEvaluation.exists = originals.evaluationExists;
  JudgeEvaluation.deleteMany = originals.evaluationDeleteMany;
  User.find = originals.userFind;
  User.updateOne = originals.userUpdateOne;
  mongoose.connection.transaction = originals.transaction;
});

test("assignment management requires the owning organizer and a competition", async () => {
  await assert.rejects(
    judgeService.getEventJudges(state.event.id, state.judges[0]),
    { statusCode: 403 },
  );
  await assert.rejects(
    judgeService.updateEventJudges(
      state.event.id,
      {
        judgeIds: state.judges.slice(0, 3).map(({ id }) => id),
        expectedVersion: 0,
      },
      { ...state.organizer.toObject(), _id: new mongoose.Types.ObjectId() },
    ),
    { statusCode: 404 },
  );
  state.event.format = "Workshop";
  await assert.rejects(
    judgeService.updateEventJudges(
      state.event.id,
      {
        judgeIds: state.judges.slice(0, 3).map(({ id }) => id),
        expectedVersion: 0,
      },
      state.organizer,
    ),
    { statusCode: 409 },
  );
});

test("owner can list judge accounts and current assignment version", async () => {
  const result = await judgeService.getEventJudges(
    state.event.id,
    state.organizer,
  );
  assert.equal(result.assignments.length, 0);
  assert.equal(result.judges.length, 4);
  assert.equal(result.expectedVersion, 0);
  assert.equal(result.locked, false);
});

test("exactly three distinct judges are assigned and stale updates are rejected", async () => {
  const judgeIds = state.judges.slice(0, 3).map(({ id }) => id);
  await assert.rejects(
    judgeService.updateEventJudges(
      state.event.id,
      { judgeIds: [judgeIds[0], judgeIds[0], judgeIds[2]], expectedVersion: 0 },
      state.organizer,
    ),
    { statusCode: 400 },
  );
  const result = await judgeService.updateEventJudges(
    state.event.id,
    { judgeIds, expectedVersion: 0 },
    state.organizer,
  );
  assert.equal(result.assignments.length, 3);
  assert.equal(state.event.judgeAssignmentVersion, 1);
  assert.equal(state.assignments.filter(({ state: status }) => status === "active").length, 3);
  assert.equal(state.audits.length, 3);

  await assert.rejects(
    judgeService.updateEventJudges(
      state.event.id,
      { judgeIds: state.judges.slice(1).map(({ id }) => id), expectedVersion: 0 },
      state.organizer,
    ),
    { statusCode: 409 },
  );
  const unchanged = await judgeService.updateEventJudges(
    state.event.id,
    { judgeIds, expectedVersion: 1 },
    state.organizer,
  );
  assert.equal(unchanged.unchanged, true);
  assert.equal(unchanged.expectedVersion, 1);
  assert.equal(state.audits.length, 3);

  state.evaluations.push({
    assignment: state.assignments[0]._id,
    latestSubmissionVersion: 0,
  });
  const cleared = await judgeService.updateEventJudges(
    state.event.id,
    { judgeIds: [], expectedVersion: 1 },
    state.organizer,
  );
  assert.equal(cleared.assignments.length, 0);
  assert.equal(cleared.expectedVersion, 2);
  assert.equal(
    state.assignments.filter(({ state: status }) => status === "active").length,
    0,
  );
  assert.equal(state.audits.length, 6);
  assert.equal(state.evaluations.length, 0);
  const unchangedEmpty = await judgeService.updateEventJudges(
    state.event.id,
    { judgeIds: [], expectedVersion: 2 },
    state.organizer,
  );
  assert.equal(unchangedEmpty.unchanged, true);
  assert.equal(unchangedEmpty.expectedVersion, 2);
});

test("scheduled judge conflicts and submitted evaluations prevent replacement", async () => {
  const judgeIds = state.judges.slice(0, 3).map(({ id }) => id);
  state.event.programState = "scheduled";
  state.event.programDay = "2027-06-30";
  state.event.sessionStartsAt = new Date("2027-06-30T04:00:00.000Z");
  state.event.sessionEndsAt = new Date("2027-06-30T05:00:00.000Z");
  const overlapping = new Event({
    _id: new mongoose.Types.ObjectId(),
    eventCode: "OTHER01",
    title: "Other scheduled event",
    description: "Another session",
    format: "Competition",
    startsAt: new Date("2027-06-10T04:00:00.000Z"),
    endsAt: new Date("2027-06-11T04:00:00.000Z"),
    venue: "Hall",
    capacity: 10,
    feePkr: 100,
    status: "published",
    createdBy: new mongoose.Types.ObjectId(),
    festival: state.event.festival,
    programState: "scheduled",
    programDay: "2027-06-30",
    sessionStartsAt: new Date("2027-06-30T04:30:00.000Z"),
    sessionEndsAt: new Date("2027-06-30T05:30:00.000Z"),
    scheduleVersion: 1,
  });
  state.overlaps = [overlapping];
  state.assignments.push({
    _id: new mongoose.Types.ObjectId(),
    event: overlapping._id,
    judge: judgeIds[0],
    state: "active",
  });

  await assert.rejects(
    judgeService.updateEventJudges(
      state.event.id,
      { judgeIds, expectedVersion: 0 },
      state.organizer,
    ),
    { statusCode: 409, message: "One or more selected judges have overlapping sessions" },
  );
  assert.equal(state.assignments.filter(({ event }) => sameId(event, state.event)).length, 0);

  state.overlaps = [];
  state.assignments = [];
  state.submitted = true;
  await assert.rejects(
    judgeService.updateEventJudges(
      state.event.id,
      { judgeIds, expectedVersion: 0 },
      state.organizer,
    ),
    { statusCode: 409 },
  );
  assert.equal(state.event.judgeAssignmentVersion, 0);
  assert.equal(state.assignments.length, 0);
});

test("judge dashboard is scoped to assigned events and present, settled teams", async () => {
  const judge = state.judges[0];
  const otherEvent = new Event({
    _id: new mongoose.Types.ObjectId(),
    eventCode: "PRIVATE01",
    title: "Unassigned private competition",
    format: "Competition",
    status: "published",
  });
  state.assignments = [
    {
      _id: new mongoose.Types.ObjectId(),
      event: state.event._id,
      judge: judge._id,
      state: "active",
      slot: 1,
    },
    { event: otherEvent._id, judge: state.judges[1]._id, state: "active", slot: 1 },
  ];
  state.event.programState = "scheduled";
  state.event.venue = "Innovation Hall";
  state.event.programDay = "2027-06-30";
  state.event.sessionStartsAt = new Date("2027-06-30T04:00:00.000Z");
  state.event.sessionEndsAt = new Date("2027-06-30T05:00:00.000Z");
  state.event.attendanceState = "final";

  const eligibleId = new mongoose.Types.ObjectId();
  const absentId = new mongoose.Types.ObjectId();
  const unpaidId = new mongoose.Types.ObjectId();
  const eligibleRoster = Array.from({ length: 4 }, (_, index) => ({
    participant: new mongoose.Types.ObjectId(),
    name: `Eligible Member ${index + 1}`,
    isCaptain: index === 0,
  }));
  const eligibleDecisions = eligibleRoster.map(({ participant }, index) => ({
    participant,
    status: index < 3 ? "present" : "absent",
  }));
  state.attendance = [
    {
      event: state.event._id,
      entry: eligibleId,
      state: "final",
      rosterSnapshot: eligibleRoster,
      decisions: eligibleDecisions,
    },
    {
      event: state.event._id,
      entry: absentId,
      state: "final",
      rosterSnapshot: [
        {
          participant: new mongoose.Types.ObjectId(),
          name: "Absent Captain",
          isCaptain: true,
        },
      ],
      decisions: [{ status: "absent", participant: new mongoose.Types.ObjectId() }],
    },
    {
      event: state.event._id,
      entry: unpaidId,
      state: "final",
      rosterSnapshot: [
        {
          participant: new mongoose.Types.ObjectId(),
          name: "Unpaid Captain",
          isCaptain: true,
        },
      ],
      decisions: [{ status: "present", participant: new mongoose.Types.ObjectId() }],
    },
  ];
  state.entries = [
    { _id: eligibleId, event: state.event._id, status: "confirmed", teamName: "Team A" },
    { _id: unpaidId, event: state.event._id, status: "confirmed", teamName: "Team B" },
  ];
  state.invoices = [{ entry: eligibleId, status: "settled", balancePkr: 0 }];
  state.evaluations = [
    {
      event: state.event._id,
      entry: eligibleId,
      assignment: state.assignments[0]._id,
      judge: judge._id,
      state: "draft",
      latestSubmissionVersion: 0,
      draftScores: { impact: 99 },
    },
    {
      event: state.event._id,
      entry: eligibleId,
      assignment: new mongoose.Types.ObjectId(),
      judge: state.judges[1]._id,
      state: "submitted",
      latestSubmissionVersion: 1,
    },
  ];

  const result = await judgeService.getJudgeDashboard(judge);
  assert.equal(result.assignments.length, 1);
  assert.equal(result.assignments[0].event.title, "Innovation Competition");
  assert.deepEqual(result.assignments[0].eligibleTeams.map(({ name }) => name), ["Team A"]);
  assert.equal(result.assignments[0].eligibleTeams[0].evaluation.state, "draft");
  assert.deepEqual(result.assignments[0].progress, { submitted: 0, total: 1 });
  assert.equal(JSON.stringify(result).includes("Unassigned private competition"), false);
  assert.equal(JSON.stringify(result).includes("draftScores"), false);
  assert.equal(JSON.stringify(result).includes(String(state.judges[1]._id)), false);
});

test("judge dashboard rejects accounts without the judge role", async () => {
  await assert.rejects(
    judgeService.getJudgeDashboard(state.organizer),
    { statusCode: 403 },
  );
});

test.afterEach(() => {
  state = createState();
});
