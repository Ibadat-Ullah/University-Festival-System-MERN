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
const ResultPublication = require("../src/models/ResultPublication");
const User = require("../src/models/User");
const evaluationService = require("../src/services/evaluationService");

function sameId(left, right) {
  return String(left?._id ?? left) === String(right?._id ?? right);
}

function query(resolve) {
  return {
    session() {
      return this;
    },
    sort() {
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve()
        .then(() =>
          typeof resolve === "function" ? resolve() : resolve,
        )
        .then(onFulfilled, onRejected);
    },
  };
}

const originals = {
  attendanceFindOne: AttendanceRecord.findOne,
  auditCreate: AuditRecord.create,
  eventFindById: Event.findById,
  eventUpdateOne: Event.updateOne,
  entryFindOne: EventEntry.findOne,
  assignmentFindOne: EventJudgeAssignment.findOne,
  submissionCreate: EvaluationSubmission.create,
  submissionFind: EvaluationSubmission.find,
  submissionFindOne: EvaluationSubmission.findOne,
  settingsFindOne: FestivalSettings.findOne,
  settingsFindOneAndUpdate: FestivalSettings.findOneAndUpdate,
  invoiceFindOne: Invoice.findOne,
  evaluationFindOne: JudgeEvaluation.findOne,
  evaluationSave: JudgeEvaluation.prototype.save,
  publicationExists: ResultPublication.exists,
  userUpdateOne: User.updateOne,
  transaction: mongoose.connection.transaction,
};

let state;

function createState() {
  const judge = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Assigned Judge",
    email: "assigned-judge@example.test",
    password: "example-password",
    role: "judge",
  });
  const otherJudge = new User({
    _id: new mongoose.Types.ObjectId(),
    name: "Other Judge",
    email: "other-judge@example.test",
    password: "example-password",
    role: "judge",
  });
  const event = new Event({
    _id: new mongoose.Types.ObjectId(),
    eventCode: "EVAL001",
    title: "Innovation Competition",
    description: "A judged competition",
    format: "Competition",
    startsAt: new Date("2027-06-10T04:00:00.000Z"),
    endsAt: new Date("2027-06-11T04:00:00.000Z"),
    venue: "Lab",
    capacity: 10,
    feePkr: 100,
    status: "published",
    createdBy: new mongoose.Types.ObjectId(),
    festival: new mongoose.Types.ObjectId(),
    programState: "scheduled",
    scheduleVersion: 1,
    judgeAssignmentVersion: 1,
    attendanceState: "final",
  });
  const entry = {
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    status: "confirmed",
    teamName: "Team Alpha",
    roster: [],
  };
  const assignment = {
    _id: new mongoose.Types.ObjectId(),
    event: event._id,
    judge: judge._id,
    state: "active",
  };
  const participant = new mongoose.Types.ObjectId();
  return {
    judge,
    otherJudge,
    event,
    entry,
    assignment,
    settings: {
      _id: new mongoose.Types.ObjectId(),
      festivalClock: new Date("2027-06-30T04:15:00.000Z"),
      registrationLockVersion: 0,
    },
    attendance: {
      event: event._id,
      entry: entry._id,
      state: "final",
      rosterSnapshot: [
        { participant, name: "Team Captain", isCaptain: true },
      ],
      decisions: [{ participant, status: "present" }],
    },
    invoice: {
      entry: entry._id,
      status: "settled",
      amountDuePkr: 100,
      verifiedAmountPkr: 100,
      balancePkr: 0,
    },
    evaluation: null,
    submissions: [],
    audits: [],
    published: false,
  };
}

function matchesContext(filter) {
  return (
    sameId(filter.event, state.event._id) &&
    sameId(filter.judge, state.judge._id) &&
    filter.state === "active"
  );
}

test.before(() => {
  AttendanceRecord.findOne = (filter) =>
    query(() =>
      sameId(filter.event, state.attendance.event) &&
      sameId(filter.entry, state.attendance.entry) &&
      filter.state === state.attendance.state
        ? state.attendance
        : null,
    );
  AuditRecord.create = async (records) => {
    state.audits.push(...records);
    return records;
  };
  Event.findById = (id) =>
    query(() => (sameId(id, state.event._id) ? state.event : null));
  Event.updateOne = async (filter, update) => {
    if (
      !sameId(filter._id, state.event._id) ||
      filter.status !== state.event.status ||
      filter.format !== state.event.format ||
      filter.attendanceState !== state.event.attendanceState ||
      filter.scheduleVersion !== state.event.scheduleVersion
    ) {
      return { matchedCount: 0 };
    }
    const versionConditions = filter.$or || [
      { judgeAssignmentVersion: filter.judgeAssignmentVersion },
    ];
    const matchesVersion = versionConditions.some((condition) =>
      condition.judgeAssignmentVersion?.$exists === false
        ? !state.event.judgeAssignmentVersion
        : condition.judgeAssignmentVersion === state.event.judgeAssignmentVersion,
    );
    if (!matchesVersion) return { matchedCount: 0 };
    state.event.registrationLockVersion =
      (state.event.registrationLockVersion || 0) +
      update.$inc.registrationLockVersion;
    return { matchedCount: 1 };
  };
  EventEntry.findOne = (filter) =>
    query(() =>
      sameId(filter._id, state.entry._id) &&
      sameId(filter.event, state.event._id) &&
      filter.status === "confirmed"
        ? state.entry
        : null,
    );
  EventJudgeAssignment.findOne = (filter) =>
    query(matchesContext(filter) ? state.assignment : null);
  EvaluationSubmission.create = async (documents) => {
    const created = documents.map((document) => ({
      ...document,
      _id: new mongoose.Types.ObjectId(),
    }));
    state.submissions.push(...created);
    return created;
  };
  EvaluationSubmission.find = (filter) =>
    query(() =>
      state.submissions
        .filter(
          (submission) =>
            sameId(submission.evaluation, filter.evaluation) &&
            sameId(submission.event, filter.event) &&
            sameId(submission.entry, filter.entry) &&
            sameId(submission.judge, filter.judge),
        )
        .sort((left, right) => left.version - right.version),
    );
  EvaluationSubmission.findOne = (filter) =>
    query(
      () =>
        state.submissions.find(
          (submission) =>
            sameId(submission.evaluation, filter.evaluation) &&
            sameId(submission.judge, filter.judge) &&
            submission.version === filter.version,
        ) || null,
    );
  FestivalSettings.findOne = () => query(() => state.settings);
  FestivalSettings.findOneAndUpdate = async (_filter, update) => {
    state.settings.registrationLockVersion +=
      update.$inc.registrationLockVersion;
    return state.settings;
  };
  Invoice.findOne = (filter) =>
    query(sameId(filter.entry, state.invoice.entry) ? state.invoice : null);
  JudgeEvaluation.findOne = (filter) =>
    query(
      state.evaluation &&
        sameId(filter.event, state.event._id) &&
        sameId(filter.entry, state.entry._id) &&
        sameId(filter.assignment, state.assignment._id) &&
        sameId(filter.judge, state.judge._id)
        ? state.evaluation
        : null,
    );
  JudgeEvaluation.prototype.save = async function saveEvaluation() {
    if (this.isNew) {
      this.__v = 0;
      this.isNew = false;
      this._id = this._id || new mongoose.Types.ObjectId();
    } else {
      this.__v += 1;
    }
    state.evaluation = this;
    return this;
  };
  ResultPublication.exists = () =>
    query(state.published ? { _id: new mongoose.Types.ObjectId() } : null);
  User.updateOne = async (filter, update) => {
    if (!sameId(filter._id, state.judge._id) || filter.role !== "judge") {
      return { matchedCount: 0 };
    }
    state.judge.registrationLockVersion =
      (state.judge.registrationLockVersion || 0) +
      update.$inc.registrationLockVersion;
    return { matchedCount: 1 };
  };
  mongoose.connection.transaction = (operation) =>
    operation({ mocked: true });
});

test.beforeEach(() => {
  state = createState();
});

test.after(() => {
  AttendanceRecord.findOne = originals.attendanceFindOne;
  AuditRecord.create = originals.auditCreate;
  Event.findById = originals.eventFindById;
  Event.updateOne = originals.eventUpdateOne;
  EventEntry.findOne = originals.entryFindOne;
  EventJudgeAssignment.findOne = originals.assignmentFindOne;
  EvaluationSubmission.create = originals.submissionCreate;
  EvaluationSubmission.find = originals.submissionFind;
  EvaluationSubmission.findOne = originals.submissionFindOne;
  FestivalSettings.findOne = originals.settingsFindOne;
  FestivalSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
  Invoice.findOne = originals.invoiceFindOne;
  JudgeEvaluation.findOne = originals.evaluationFindOne;
  JudgeEvaluation.prototype.save = originals.evaluationSave;
  ResultPublication.exists = originals.publicationExists;
  User.updateOne = originals.userUpdateOne;
  mongoose.connection.transaction = originals.transaction;
});

test("private evaluation reads return only the assigned judge's drafts and versions", async () => {
  state.evaluation = new JudgeEvaluation({
    _id: new mongoose.Types.ObjectId(),
    event: state.event._id,
    entry: state.entry._id,
    assignment: state.assignment._id,
    judge: state.judge._id,
    draftScores: { design: 90, execution: 80, impact: 70 },
    draftUpdatedAt: state.settings.festivalClock,
    state: "submitted",
    latestSubmissionVersion: 1,
  });
  state.submissions.push(
    {
      evaluation: state.evaluation._id,
      event: state.event._id,
      entry: state.entry._id,
      judge: state.judge._id,
      version: 1,
      design: 80,
      execution: 70,
      impact: 60,
      submittedAt: state.settings.festivalClock,
    },
    {
      evaluation: state.evaluation._id,
      event: state.event._id,
      entry: state.entry._id,
      judge: state.otherJudge._id,
      version: 9,
      design: 100,
      execution: 100,
      impact: 100,
      submittedAt: state.settings.festivalClock,
    },
  );

  const response = await evaluationService.getEvaluation(
    state.event.id,
    state.entry._id,
    state.judge,
  );
  assert.deepEqual(response.evaluation.scores, {
    design: 90,
    execution: 80,
    impact: 70,
  });
  assert.equal(response.history.length, 1);
  assert.equal(response.history[0].version, 1);
  assert.equal(response.history[0].author, String(state.judge._id));
  assert.equal(JSON.stringify(response).includes(String(state.otherJudge._id)), false);
  assert.equal(JSON.stringify(response).includes("100"), false);
});

test("unauthorized judges and ineligible entries cannot access evaluations", async () => {
  await assert.rejects(
    evaluationService.getEvaluation(state.event.id, state.entry._id, {
      ...state.judge.toObject(),
      role: "participant",
    }),
    { statusCode: 403 },
  );
  await assert.rejects(
    evaluationService.getEvaluation(state.event.id, state.entry._id, state.otherJudge),
    { statusCode: 404 },
  );

  state.attendance.decisions[0].status = "absent";
  await assert.rejects(
    evaluationService.getEvaluation(state.event.id, state.entry._id, state.judge),
    { statusCode: 403, message: "The captain and at least 75% of this team's roster must be present" },
  );
  state.attendance.decisions[0].status = "present";
  state.invoice.balancePkr = 1;
  await assert.rejects(
    evaluationService.getEvaluation(state.event.id, state.entry._id, state.judge),
    { statusCode: 403, message: "This team's invoice must be fully settled before judging" },
  );
});

test("the captain and at least 75 percent of the roster must be present", async () => {
  const participants = Array.from(
    { length: 4 },
    () => new mongoose.Types.ObjectId(),
  );
  state.attendance.rosterSnapshot = participants.map((participant, index) => ({
    participant,
    name: `Member ${index + 1}`,
    isCaptain: index === 0,
  }));
  state.attendance.decisions = participants.map((participant, index) => ({
    participant,
    status: index < 3 ? "present" : "absent",
  }));
  const eligible = await evaluationService.getEvaluation(
    state.event.id,
    state.entry._id,
    state.judge,
  );
  assert.equal(eligible.evaluation.latestSubmissionVersion, 0);

  state.attendance.decisions[0].status = "absent";
  await assert.rejects(
    evaluationService.getEvaluation(
      state.event.id,
      state.entry._id,
      state.judge,
    ),
    { statusCode: 403 },
  );
});

test("draft validation rejects missing criteria, fractional scores, and out-of-range values", async () => {
  const valid = { design: 0, execution: 100, impact: 50 };
  const invalidScores = [
    { design: 50, execution: 50 },
    { design: -1, execution: 50, impact: 50 },
    { design: 101, execution: 50, impact: 50 },
    { design: 50.5, execution: 50, impact: 50 },
    { design: "50", execution: 50, impact: 50 },
  ];
  for (const scores of invalidScores) {
    await assert.rejects(
      evaluationService.saveDraft(
        state.event.id,
        state.entry._id,
        { scores, expectedRevision: 0 },
        state.judge,
      ),
      { statusCode: 400 },
    );
  }
  assert.equal(state.evaluation, null);

  const saved = await evaluationService.saveDraft(
    state.event.id,
    state.entry._id,
    { scores: valid, expectedRevision: 0, expectedVersion: 0 },
    state.judge,
  );
  assert.deepEqual(saved.evaluation.scores, valid);
  assert.equal(saved.evaluation.state, "draft");
  assert.equal(saved.evaluation.latestSubmissionVersion, 0);
  assert.equal(state.submissions.length, 0);
});

test("submissions require all scores and append immutable revisions", async () => {
  const partialDraft = await evaluationService.saveDraft(
    state.event.id,
    state.entry._id,
    {
      scores: { design: 40, execution: null, impact: 60 },
      expectedRevision: 0,
    },
    state.judge,
  );
  await assert.rejects(
    evaluationService.submitEvaluation(
      state.event.id,
      state.entry._id,
      {
        expectedVersion: 0,
        expectedRevision: partialDraft.evaluation.revision,
      },
      state.judge,
    ),
    { statusCode: 400 },
  );
  assert.equal(state.submissions.length, 0);

  const completedDraft = await evaluationService.saveDraft(
    state.event.id,
    state.entry._id,
    {
      scores: { design: 0, execution: 100, impact: 100 },
      expectedVersion: 0,
      expectedRevision: partialDraft.evaluation.revision,
    },
    state.judge,
  );
  const first = await evaluationService.submitEvaluation(
    state.event.id,
    state.entry._id,
    {
      expectedVersion: 0,
      expectedRevision: completedDraft.evaluation.revision,
    },
    state.judge,
  );
  assert.equal(first.submission.version, 1);
  assert.equal(first.submission.scores.design, 0);
  assert.equal(state.evaluation.latestSubmissionVersion, 1);
  assert.equal(state.audits.length, 1);
  assert.equal(state.audits[0].actor, state.judge._id);

  const revisedDraft = await evaluationService.saveDraft(
    state.event.id,
    state.entry._id,
    {
      scores: { design: 100, execution: 100, impact: 100 },
      expectedVersion: 1,
      expectedRevision: first.revision,
    },
    state.judge,
  );
  assert.equal(state.submissions[0].design, 0);
  assert.equal(revisedDraft.evaluation.latestSubmissionVersion, 1);
  assert.equal(revisedDraft.evaluation.state, "submitted");

  const second = await evaluationService.submitEvaluation(
    state.event.id,
    state.entry._id,
    {
      expectedVersion: 1,
      expectedRevision: revisedDraft.evaluation.revision,
    },
    state.judge,
  );
  assert.equal(second.submission.version, 2);
  assert.equal(second.submission.scores.design, 100);
  assert.equal(state.submissions[0].design, 0);
  assert.equal(state.submissions[1].design, 100);
  assert.deepEqual(
    state.submissions.map(({ version }) => version),
    [1, 2],
  );
  assert.equal(state.audits.length, 2);
});

test("stale revisions and published evaluations cannot be changed", async () => {
  const saved = await evaluationService.saveDraft(
    state.event.id,
    state.entry._id,
    {
      scores: { design: 75, execution: 75, impact: 75 },
      expectedRevision: 0,
    },
    state.judge,
  );
  const updated = await evaluationService.saveDraft(
    state.event.id,
    state.entry._id,
    {
      scores: { design: 80, execution: 80, impact: 80 },
      expectedRevision: saved.evaluation.revision,
    },
    state.judge,
  );
  await assert.rejects(
    evaluationService.saveDraft(
      state.event.id,
      state.entry._id,
      {
        scores: { design: 80, execution: 80, impact: 80 },
        expectedRevision: saved.evaluation.revision,
      },
      state.judge,
    ),
    { statusCode: 409 },
  );
  assert.equal(state.evaluation.draftScores.design, 80);

  state.published = true;
  await assert.rejects(
    evaluationService.saveDraft(
      state.event.id,
      state.entry._id,
      {
        scores: { design: 80, execution: 80, impact: 80 },
        expectedRevision: updated.evaluation.revision,
      },
      state.judge,
    ),
    { statusCode: 409, message: "Evaluations cannot be changed after results are published" },
  );
  assert.equal(state.evaluation.draftScores.design, 80);
});
