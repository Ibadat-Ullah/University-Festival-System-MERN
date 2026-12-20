const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");

const {
  calculateRankings,
  classifyCompetitionEntries,
  collectCurrentSubmissions,
  makeRankedTeam,
  requireThreeCurrentSubmissions,
  roundHalfUp,
} = require("../src/services/rankingService");
const {
  assessCompetitionAttendance,
} = require("../src/utils/competitionEligibility");

function roster(memberCount, captainIndex = 0) {
  return Array.from({ length: memberCount }, (_, index) => ({
    participant: `participant-${index + 1}`,
    name: `Member ${index + 1}`,
    isCaptain: index === captainIndex,
  }));
}

function decisions(rosterSnapshot, presentIndexes) {
  return rosterSnapshot.map((member, index) => ({
    participant: member.participant,
    status: presentIndexes.includes(index) ? "present" : "absent",
  }));
}

function entry(id, rosterSnapshot = roster(4), submittedAt = "2027-06-01T10:00:00Z") {
  return {
    _id: id,
    team: `team-${id}`,
    teamName: `Team ${id}`,
    roster: rosterSnapshot.map(({ participant, name }) => ({
      participant,
      name,
    })),
    captain: rosterSnapshot.find(({ isCaptain }) => isCaptain)?.participant,
    submittedAt: new Date(submittedAt),
  };
}

function settledInvoice(entryId) {
  return {
    entry: entryId,
    status: "settled",
    amountDuePkr: 100,
    verifiedAmountPkr: 100,
    balancePkr: 0,
  };
}

function scores(design, execution, impact) {
  return { design, execution, impact };
}

test("qualification requires the captain and rounds 75 percent up", () => {
  const fourMemberRoster = roster(4);
  assert.deepEqual(
    assessCompetitionAttendance(
      fourMemberRoster,
      decisions(fourMemberRoster, [0, 1, 2]),
    ),
    {
      qualified: true,
      requiredPresentCount: 3,
      presentCount: 3,
      rosterCount: 4,
    },
  );

  const twoMemberRoster = roster(2);
  assert.equal(
    assessCompetitionAttendance(
      twoMemberRoster,
      decisions(twoMemberRoster, [0]),
    ).qualified,
    false,
  );
  assert.equal(
    assessCompetitionAttendance(
      twoMemberRoster,
      decisions(twoMemberRoster, [0, 1]),
    ).requiredPresentCount,
    2,
  );
});

test("a captain absence and incomplete attendance exclude the team with explanations", () => {
  const teamRoster = roster(4);
  const captainAbsent = assessCompetitionAttendance(
    teamRoster,
    decisions(teamRoster, [1, 2, 3]),
  );
  assert.equal(captainAbsent.qualified, false);
  assert.match(captainAbsent.reason, /captain was not present/i);

  const incomplete = assessCompetitionAttendance(teamRoster, decisions(teamRoster, [0, 1]).slice(1));
  assert.equal(incomplete.qualified, false);
  assert.match(incomplete.reason, /missing a decision/i);
});

test("entry classification keeps unrecorded, unqualified and unsettled teams unranked", () => {
  const teams = [
    entry("qualified"),
    entry("missing-attendance"),
    entry("captain-absent"),
    entry("unsettled"),
  ];
  const attendanceRecords = [
    {
      entry: "qualified",
      state: "final",
      rosterSnapshot: roster(4),
      decisions: decisions(roster(4), [0, 1, 2]),
    },
    {
      entry: "captain-absent",
      state: "final",
      rosterSnapshot: roster(4),
      decisions: decisions(roster(4), [1, 2, 3]),
    },
    {
      entry: "unsettled",
      state: "final",
      rosterSnapshot: roster(4),
      decisions: decisions(roster(4), [0, 1, 2]),
    },
  ];
  const result = classifyCompetitionEntries(teams, attendanceRecords, [
    settledInvoice("qualified"),
    {
      entry: "unsettled",
      status: "unpaid",
      amountDuePkr: 100,
      verifiedAmountPkr: 50,
      balancePkr: 50,
    },
  ]);

  assert.deepEqual(
    result.qualifiedTeams.map(({ entry: qualifiedEntry }) => qualifiedEntry._id),
    ["qualified"],
  );
  assert.deepEqual(
    result.excludedTeams.map(({ entry: excludedEntry }) => excludedEntry),
    ["missing-attendance", "captain-absent", "unsettled"],
  );
  assert.match(result.excludedTeams[0].exclusionReason, /attendance was not recorded/i);
  assert.match(result.excludedTeams[1].exclusionReason, /captain was not present/i);
  assert.match(result.excludedTeams[2].exclusionReason, /invoice is not fully settled/i);
  for (const excluded of result.excludedTeams) {
    assert.ok(excluded.exclusionReason);
    assert.equal(excluded.rosterSnapshot.length, 4);
  }
});

test("ranking averages use all three scores and weighted totals round half up for display", () => {
  const team = makeRankedTeam(
    {
      _id: "entry-1",
      team: "team-1",
      teamName: "Team One",
    },
    roster(4),
    [
      scores(80, 90, 70),
      scores(80, 91, 71),
      scores(81, 92, 72),
    ],
    0,
    new Date("2027-06-01T10:00:00Z"),
  );

  assert.equal(team.designScoreSum, 241);
  assert.equal(team.executionScoreSum, 273);
  assert.equal(team.impactScoreSum, 213);
  assert.equal(team.weightedTotalNumerator, 24560);
  assert.equal(team.designAverage.toString(), "80.33");
  assert.equal(team.executionAverage.toString(), "91.00");
  assert.equal(team.impactAverage.toString(), "71.00");
  assert.equal(team.weightedTotal.toString(), "81.87");
  assert.equal(roundHalfUp(5, 2), 3);
});

test("ranking uses the latest submitted version from each assigned judge", () => {
  const assignments = ["judge-1", "judge-2", "judge-3"].map((judge, index) => ({
    _id: `assignment-${index + 1}`,
    judge,
  }));
  const evaluations = assignments.map((assignment, index) => ({
    _id: `evaluation-${index + 1}`,
    event: "event-1",
    entry: "entry-1",
    assignment: assignment._id,
    judge: assignment.judge,
    latestSubmissionVersion: index === 0 ? 2 : 1,
    state: "submitted",
  }));
  const submissions = evaluations.flatMap((evaluation, index) => {
    const previousVersion =
      index === 0
        ? [
            {
              evaluation: evaluation._id,
              event: evaluation.event,
              entry: evaluation.entry,
              judge: evaluation.judge,
              version: 1,
              design: 1,
              execution: 1,
              impact: 1,
            },
          ]
        : [];
    return [
      ...previousVersion,
      {
        evaluation: evaluation._id,
        event: evaluation.event,
        entry: evaluation.entry,
        judge: evaluation.judge,
        version: evaluation.latestSubmissionVersion,
        design: 80 + index,
        execution: 85 + index,
        impact: 90 + index,
      },
    ];
  });
  const currentByEntry = collectCurrentSubmissions(
    evaluations,
    submissions,
    assignments,
  );
  const selected = requireThreeCurrentSubmissions(
    "entry-1",
    currentByEntry,
    ["judge-1", "judge-2", "judge-3"],
  );

  assert.equal(selected.length, 3);
  assert.equal(selected[0].version, 2);
  assert.equal(selected[0].design, 80);
  const incompleteByEntry = new Map(currentByEntry);
  const incompleteJudges = new Map(currentByEntry.get("entry-1"));
  incompleteJudges.delete("judge-3");
  incompleteByEntry.set("entry-1", incompleteJudges);
  assert.throws(
    () =>
      requireThreeCurrentSubmissions("entry-1", incompleteByEntry, [
        "judge-1",
        "judge-2",
        "judge-3",
      ]),
    /current submission from all three assigned judges/i,
  );
});

test("ranking uses unrounded total, execution average, then original entry order", () => {
  const baseline = {
    team: "team",
    teamName: "Team",
    rosterSnapshot: roster(2),
    designScoreSum: 100,
    impactScoreSum: 100,
    weightedTotal: mongoose.Types.Decimal128.fromString("50.00"),
  };
  const ranked = calculateRankings([
    {
      ...baseline,
      entry: "submitted-second",
      weightedTotalNumerator: 10000,
      executionScoreSum: 100,
      originalOrder: 1,
      submittedAt: new Date("2027-06-01T10:01:00Z"),
    },
    {
      ...baseline,
      entry: "higher-execution",
      weightedTotalNumerator: 10000,
      executionScoreSum: 101,
      originalOrder: 2,
      submittedAt: new Date("2027-06-01T10:02:00Z"),
    },
    {
      ...baseline,
      entry: "higher-unrounded-total",
      weightedTotalNumerator: 10005,
      executionScoreSum: 99,
      originalOrder: 3,
      submittedAt: new Date("2027-06-01T10:03:00Z"),
    },
    {
      ...baseline,
      entry: "submitted-first",
      weightedTotalNumerator: 10000,
      executionScoreSum: 100,
      originalOrder: 0,
      submittedAt: new Date("2027-06-01T10:00:00Z"),
    },
  ]);

  assert.deepEqual(
    ranked.map(({ entry: rankedEntry, rank }) => [rankedEntry, rank]),
    [
      ["higher-unrounded-total", 1],
      ["higher-execution", 2],
      ["submitted-first", 3],
      ["submitted-second", 4],
    ],
  );
  assert.equal(
    ranked.some(({ rank }) => rank === 0),
    false,
  );
});
