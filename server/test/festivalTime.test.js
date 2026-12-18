const assert = require("node:assert/strict");
const test = require("node:test");
const FestivalSettings = require("../src/models/FestivalSettings");
const {
  addDays,
  getFestivalWindow,
  isMinuteAligned,
  isValidDateOnly,
} = require("../src/utils/festivalTime");
const { validateEventSchedule } = require("../src/services/eventService");

test("festival date utilities validate dates and derive three consecutive days", () => {
  assert.equal(isValidDateOnly("2028-02-29"), true);
  assert.equal(isValidDateOnly("2027-02-29"), false);
  assert.equal(isValidDateOnly("2027-7-01"), false);
  assert.equal(addDays("2026-12-31", 2), "2027-01-02");

  const window = getFestivalWindow("2027-07-01");
  assert.equal(window.endDate, "2027-07-03");
  assert.equal(window.startsAt.toISOString(), "2027-06-30T19:00:00.000Z");
  assert.equal(window.endsAt.toISOString(), "2027-07-03T18:59:00.000Z");
});

test("festival settings reject non-consecutive dates and sub-minute clocks", async () => {
  const valid = new FestivalSettings({
    festivalStartDate: "2027-07-01",
    festivalEndDate: "2027-07-03",
    festivalClock: new Date("2027-06-30T19:00:00.000Z"),
  });
  await valid.validate();

  const invalidRange = new FestivalSettings({
    festivalStartDate: "2027-07-01",
    festivalEndDate: "2027-07-04",
    festivalClock: new Date("2027-06-30T19:00:00.000Z"),
  });
  await assert.rejects(
    invalidRange.validate(),
    (error) => Boolean(error.errors.festivalEndDate),
  );

  const impreciseClock = new FestivalSettings({
    festivalStartDate: "2027-07-01",
    festivalEndDate: "2027-07-03",
    festivalClock: new Date("2027-06-30T19:00:30.000Z"),
  });
  await assert.rejects(
    impreciseClock.validate(),
    (error) => Boolean(error.errors.festivalClock),
  );
  assert.equal(isMinuteAligned(new Date("2027-06-30T19:00:00.000Z")), true);
  assert.equal(isMinuteAligned(new Date("2027-06-30T19:00:01.000Z")), false);
});

test("registration windows use minute precision and close before festival day one", () => {
  const settings = {
    festivalStartDate: "2027-07-01",
    festivalClock: new Date("2027-06-30T19:00:00.000Z"),
  };

  assert.doesNotThrow(() =>
    validateEventSchedule(
      "2027-06-20T19:00:00.000Z",
      "2027-06-20T20:00:00.000Z",
      settings,
    ),
  );
  assert.throws(
    () =>
      validateEventSchedule(
        "2027-06-30T19:00:30.000Z",
        "2027-06-30T20:00:00.000Z",
        settings,
      ),
    { statusCode: 400 },
  );
  assert.throws(
    () =>
      validateEventSchedule(
        "2027-07-01T00:00",
        "2027-07-01T01:00",
        settings,
      ),
    { statusCode: 400 },
  );
  assert.throws(
    () =>
      validateEventSchedule(
        "2027-06-30T18:00:00.000Z",
        "2027-06-30T19:00:00.000Z",
        settings,
      ),
    { statusCode: 400 },
  );
  assert.throws(
    () => validateEventSchedule("2027-07-01T10:00:00Z", "2027-07-01T11:00:00Z", {}),
    { statusCode: 409 },
  );
});
