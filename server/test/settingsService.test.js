const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const test = require("node:test");
const Event = require("../src/models/Event");
const FestivalSettings = require("../src/models/FestivalSettings");
const settingsService = require("../src/services/settingsService");

const originalFindOneAndUpdate = FestivalSettings.findOneAndUpdate;
const originalEventFind = Event.find;
let settings;
let matchingEvents;
let forceClockConflict;

test.beforeEach(() => {
  settings = new FestivalSettings({
    key: "default",
    festivalName: "Festival",
    festivalStartDate: "2027-07-01",
    festivalEndDate: "2027-07-03",
    festivalClock: new Date("2027-06-30T19:00:00.000Z"),
  });
  settings.save = async () => settings;
  matchingEvents = [];
  forceClockConflict = false;

  FestivalSettings.findOneAndUpdate = async (filter, update) => {
    if (filter.key === "default") return settings;
    if (forceClockConflict) return null;
    settings.set(update.$set);
    return settings;
  };
  Event.find = () => ({
    select: async () => matchingEvents,
  });
});

test.after(() => {
  FestivalSettings.findOneAndUpdate = originalFindOneAndUpdate;
  Event.find = originalEventFind;
});

test("admin clock advances by whole minutes and rejects non-forward updates", async () => {
  const user = { id: new mongoose.Types.ObjectId() };
  const result = await settingsService.advanceClock({ minutes: 5 }, user);
  assert.equal(result.festivalClock.toISOString(), "2027-06-30T19:05:00.000Z");
  assert.equal(result.updatedBy.toString(), user.id.toString());

  await assert.rejects(
    settingsService.advanceClock({ minutes: 0 }, user),
    (error) => error.statusCode === 400,
  );

  const beyondFestival = await settingsService.advanceClock(
    { festivalClock: "2027-07-10T12:00:00+05:00" },
    user,
  );
  assert.equal(beyondFestival.festivalClock.toISOString(), "2027-07-10T07:00:00.000Z");
  await assert.rejects(
    settingsService.advanceClock(
      { festivalClock: "2027-07-10T11:59:00+05:00" },
      user,
    ),
    (error) => error.statusCode === 400,
  );
});

test("clock refuses concurrent updates rather than overwriting them", async () => {
  forceClockConflict = true;
  await assert.rejects(
    settingsService.advanceClock({ minutes: 1 }, { id: new mongoose.Types.ObjectId() }),
    (error) => error.statusCode === 409,
  );
});

test("admin date configuration derives day three and accepts the initial Karachi clock", async () => {
  settings = new FestivalSettings({ key: "default", festivalName: "Festival" });
  settings.save = async () => settings;
  const updated = await settingsService.updateSettings(
    {
      festivalStartDate: "2027-01-01",
      festivalClock: "2027-01-01T12:34:00+05:00",
    },
    { id: new mongoose.Types.ObjectId() },
  );

  assert.equal(updated.festivalEndDate, "2027-01-03");
  assert.equal(updated.festivalClock.toISOString(), "2027-01-01T07:34:00.000Z");
  assert.equal(updated.timezone, "Asia/Karachi");
});

test("admin cannot select past dates, move the clock backwards, or change locked dates", async () => {
  const user = { id: new mongoose.Types.ObjectId() };
  await assert.rejects(
    settingsService.updateSettings(
      { festivalStartDate: "2020-01-01" },
      user,
    ),
    (error) => error.statusCode === 400,
  );

  settings.festivalClock = new Date("2027-01-01T05:00:00.000Z");
  await assert.rejects(
    settingsService.updateSettings(
      { festivalClock: "2027-01-01T09:59:00+05:00" },
      user,
    ),
    (error) => error.statusCode === 400,
  );

  settings.datesLockedAt = new Date();
  await assert.rejects(
    settingsService.updateSettings(
      { festivalStartDate: "2027-07-02" },
      user,
    ),
    (error) => error.statusCode === 409,
  );
});

test("date changes that exclude existing events are rejected", async () => {
  matchingEvents = [
    {
      startsAt: new Date("2027-07-02T10:00:00.000Z"),
      endsAt: new Date("2027-07-02T11:00:00.000Z"),
    },
  ];
  await assert.rejects(
    settingsService.updateSettings(
      { festivalStartDate: "2027-07-02" },
      { id: new mongoose.Types.ObjectId() },
    ),
    (error) => error.statusCode === 409,
  );
});
