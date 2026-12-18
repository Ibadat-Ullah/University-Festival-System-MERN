const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");
const { buildSeedFixtures, readSeedConfig } = require("../src/scripts/seedFestival");
const { deriveEventState, exceedsConcurrentLimit } = require("../src/utils/eventRules");
const { getFestivalWindow, isMinuteAligned } = require("../src/utils/festivalTime");

test("seed fixtures include both formats and published events in all three clock states", () => {
  const festivalId = new mongoose.Types.ObjectId();
  const organizerOneId = new mongoose.Types.ObjectId();
  const organizerTwoId = new mongoose.Types.ObjectId();
  const fixtures = buildSeedFixtures({
    festivalStartDate: "2030-06-30",
    festivalId,
    organizerOneId,
    organizerTwoId,
  });

  assert.equal(fixtures.events.length, 8);
  assert.equal(fixtures.festivalEndDate, "2030-07-02");
  assert.deepEqual(
    new Set(fixtures.events.map((event) => event.format)),
    new Set(["Workshop", "Competition"]),
  );
  assert.deepEqual(
    new Set(
      fixtures.events.map((event) =>
        deriveEventState(event, fixtures.festivalClock),
      ),
    ),
    new Set(["Closed", "Open", "Upcoming"]),
  );

  const window = getFestivalWindow(fixtures.festivalStartDate);
  assert.ok(
    fixtures.festivalClock.getTime() <= window.startsAt.getTime() - 7 * 24 * 60 * 60 * 1000,
  );
  for (const event of fixtures.events) {
    assert.match(event.eventCode, /^EVT[A-F0-9]{10}$/);
    assert.equal(event.status, "published");
    assert.ok(isMinuteAligned(event.startsAt));
    assert.ok(isMinuteAligned(event.endsAt));
    assert.ok(event.endsAt > event.startsAt);
    assert.ok(event.endsAt < window.startsAt);
  }

  const workshops = fixtures.events.filter((event) => event.format === "Workshop");
  for (const candidate of workshops) {
    const overlapping = workshops.filter(
      (event) =>
        event.createdBy.toString() === candidate.createdBy.toString() &&
        event.eventCode !== candidate.eventCode &&
        event.startsAt < candidate.endsAt &&
        event.endsAt > candidate.startsAt,
    );
    assert.equal(exceedsConcurrentLimit(candidate, overlapping), false);
  }
});

test("seed command requires explicit confirmation, future dates, and non-placeholder credentials", () => {
  const env = {
    SEED_CONFIRM: "true",
    SEED_FESTIVAL_START_DATE: "2030-06-30",
    SEED_ADMIN_EMAIL: "admin@example.test",
    SEED_ADMIN_PASSWORD: "a-unique-admin-passphrase",
    SEED_ORGANIZER_ONE_EMAIL: "organizer-one@example.test",
    SEED_ORGANIZER_ONE_PASSWORD: "unique-organizer-one-passphrase",
    SEED_ORGANIZER_TWO_EMAIL: "organizer-two@example.test",
    SEED_ORGANIZER_TWO_PASSWORD: "unique-organizer-two-passphrase",
  };
  assert.doesNotThrow(() => readSeedConfig(env));
  assert.throws(
    () => readSeedConfig({ ...env, SEED_CONFIRM: "false" }),
    /SEED_CONFIRM=true/,
  );
  assert.throws(
    () => readSeedConfig({ ...env, SEED_ADMIN_PASSWORD: "replace-this" }),
    /SEED_ADMIN_PASSWORD/,
  );
  assert.throws(
    () => readSeedConfig({ ...env, SEED_ADMIN_PASSWORD: env.SEED_ORGANIZER_ONE_PASSWORD }),
    /different seed password/,
  );
  assert.throws(
    () => readSeedConfig({ ...env, SEED_ORGANIZER_TWO_EMAIL: env.SEED_ADMIN_EMAIL }),
    /email addresses must be unique/,
  );
});
