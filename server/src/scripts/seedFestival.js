const mongoose = require("mongoose");
const Event = require("../models/Event");
const User = require("../models/User");
const connectDatabase = require("../config/database");
const { validateEnv } = require("../config/env");
const { ensureDefaultSettings } = require("../services/settingsService");
const {
  addDays,
  isValidDateOnly,
  startOfKarachiDay,
  todayInKarachi,
} = require("../utils/festivalTime");

const dayMilliseconds = 24 * 60 * 60 * 1000;
const minuteMilliseconds = 60 * 1000;

function buildSeedFixtures({
  festivalStartDate,
  festivalId,
  organizerOneId,
  organizerTwoId,
}) {
  if (!isValidDateOnly(festivalStartDate)) {
    throw new Error("Seed festival start date must use YYYY-MM-DD format");
  }
  if (!festivalId || !organizerOneId || !organizerTwoId) {
    throw new Error("Festival and organizer IDs are required to build seed events");
  }

  const firstDay = startOfKarachiDay(festivalStartDate);
  const at = (day, minutesAfterMidnight) =>
    new Date(
      firstDay.getTime() +
        day * dayMilliseconds +
        minutesAfterMidnight * minuteMilliseconds,
    );
  const eventDefinitions = [
    ["Closed Workshop", "Workshop", -9, 9 * 60, 10 * 60, 1, organizerOneId],
    ["Closed Competition", "Competition", -8, 10 * 60, 11 * 60, 2, organizerTwoId],
    ["Open Workshop", "Workshop", -8, 10 * 60, 14 * 60, 3, organizerTwoId],
    ["Open Competition", "Competition", -8, 11 * 60, 13 * 60, 4, organizerOneId],
    ["Upcoming Workshop", "Workshop", -7, 9 * 60, 10 * 60, 5, organizerOneId],
    ["Upcoming Competition", "Competition", -6, 10 * 60, 11 * 60, 6, organizerTwoId],
    ["Upcoming Day Two Workshop", "Workshop", -5, 13 * 60, 14 * 60, 7, organizerTwoId],
    ["Upcoming Day Three Competition", "Competition", -4, 14 * 60, 15 * 60, 8, organizerOneId],
  ];

  return {
    festivalStartDate,
    festivalEndDate: addDays(festivalStartDate, 2),
    festivalClock: at(-8, 12 * 60),
    events: eventDefinitions.map(
      ([title, format, day, startsAt, endsAt, code, createdBy]) => ({
        eventCode: `EVT${code.toString(16).toUpperCase().padStart(10, "0")}`,
        title,
        description: `${title} at the festival.`,
        format,
        startsAt: at(day, startsAt),
        endsAt: at(day, endsAt),
        venue: "Main Festival Hall",
        capacity: 20,
        feePkr: code % 2 ? 500 : 0,
        status: "published",
        createdBy,
        festival: festivalId,
      }),
    ),
  };
}

function readSeedConfig(env) {
  if (env.SEED_CONFIRM !== "true") {
    throw new Error("Set SEED_CONFIRM=true only when intentionally seeding this database");
  }

  const requiredNames = [
    "SEED_FESTIVAL_START_DATE",
    "SEED_ADMIN_EMAIL",
    "SEED_ADMIN_PASSWORD",
    "SEED_ORGANIZER_ONE_EMAIL",
    "SEED_ORGANIZER_ONE_PASSWORD",
    "SEED_ORGANIZER_TWO_EMAIL",
    "SEED_ORGANIZER_TWO_PASSWORD",
  ];
  const missing = requiredNames.filter((name) => !env[name]);
  if (missing.length) {
    throw new Error(`Missing seed configuration: ${missing.join(", ")}`);
  }
  if (!isValidDateOnly(env.SEED_FESTIVAL_START_DATE)) {
    throw new Error("SEED_FESTIVAL_START_DATE must use YYYY-MM-DD format");
  }
  if (env.SEED_FESTIVAL_START_DATE < todayInKarachi()) {
    throw new Error("SEED_FESTIVAL_START_DATE must be today or a future Karachi date");
  }

  const accounts = [
    ["SEED_ADMIN_EMAIL", "SEED_ADMIN_PASSWORD"],
    ["SEED_ORGANIZER_ONE_EMAIL", "SEED_ORGANIZER_ONE_PASSWORD"],
    ["SEED_ORGANIZER_TWO_EMAIL", "SEED_ORGANIZER_TWO_PASSWORD"],
  ];
  for (const [emailKey, passwordKey] of accounts) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env[emailKey])) {
      throw new Error(`${emailKey} must be a valid email address`);
    }
    if (
      env[passwordKey].length < 12 ||
      Buffer.byteLength(env[passwordKey], "utf8") > 72 ||
      env[passwordKey].toLowerCase().includes("replace-this")
    ) {
      throw new Error(`${passwordKey} must be a unique password from 12 to 72 UTF-8 bytes`);
    }
  }
  const normalizedEmails = accounts.map(([emailKey]) =>
    env[emailKey].trim().toLowerCase(),
  );
  if (new Set(normalizedEmails).size !== accounts.length) {
    throw new Error("Seed account email addresses must be unique");
  }
  const passwords = accounts.map(([, passwordKey]) => env[passwordKey]);
  if (new Set(passwords).size !== accounts.length) {
    throw new Error("Use a different seed password for each account");
  }
  return {
    festivalStartDate: env.SEED_FESTIVAL_START_DATE,
    admin: {
      email: env.SEED_ADMIN_EMAIL,
      password: env.SEED_ADMIN_PASSWORD,
      name: "Festival Administrator",
      role: "admin",
    },
    organizers: [
      {
        email: env.SEED_ORGANIZER_ONE_EMAIL,
        password: env.SEED_ORGANIZER_ONE_PASSWORD,
        name: "Festival Organizer One",
        role: "organizer",
      },
      {
        email: env.SEED_ORGANIZER_TWO_EMAIL,
        password: env.SEED_ORGANIZER_TWO_PASSWORD,
        name: "Festival Organizer Two",
        role: "organizer",
      },
    ],
  };
}

async function ensureSeedAccounts(accounts, existingEvents) {
  const existingAccounts = await Promise.all(
    accounts.map((account) =>
      User.findOne({ email: account.email.trim().toLowerCase() }),
    ),
  );
  for (const [index, existing] of existingAccounts.entries()) {
    const account = accounts[index];
    if (existing && existing.role !== account.role) {
      throw new Error(
        `Seed account ${account.email.trim().toLowerCase()} already exists with a different role`,
      );
    }
    if (existingEvents.length > 0 && !existing) {
      throw new Error(
        "Seed accounts are missing while seed events exist; refusing to create inconsistent ownership",
      );
    }
  }
  return Promise.all(
    accounts.map(
      (account, index) =>
        existingAccounts[index] ||
        User.create({
          ...account,
          email: account.email.trim().toLowerCase(),
        }),
    ),
  );
}

function assertSeedPreconditions(existingEvents, settings, festivalStartDate) {
  const allowedCodes = new Set(
    Array.from(
      { length: 8 },
      (_value, index) =>
        `EVT${(index + 1).toString(16).toUpperCase().padStart(10, "0")}`,
    ),
  );
  if (existingEvents.some((event) => !allowedCodes.has(event.eventCode))) {
    throw new Error(
      "Seeding is limited to an empty database or a partial copy of this seed set; existing events were left untouched",
    );
  }
  if (
    (existingEvents.length > 0 || settings.datesLockedAt) &&
    settings.festivalStartDate !== festivalStartDate
  ) {
    throw new Error("Existing festival dates are locked or in use and do not match the seed date");
  }
  if (settings.datesLockedAt && existingEvents.length === 0) {
    throw new Error("Festival dates are locked but no seed events exist; refusing to seed");
  }
}

async function seedFestival(env = process.env) {
  const config = readSeedConfig(env);
  validateEnv();
  await connectDatabase();

  try {
    const settings = await ensureDefaultSettings();
    const existingEvents = await Event.find({}).select(
      "eventCode createdBy festival title format status",
    );
    assertSeedPreconditions(
      existingEvents,
      settings,
      config.festivalStartDate,
    );
    const [admin, organizerOne, organizerTwo] = await ensureSeedAccounts(
      [config.admin, ...config.organizers],
      existingEvents,
    );
    const fixtures = buildSeedFixtures({
      festivalStartDate: config.festivalStartDate,
      festivalId: settings.id,
      organizerOneId: organizerOne.id,
      organizerTwoId: organizerTwo.id,
    });

    for (const existing of existingEvents) {
      const expected = fixtures.events.find(
        (event) => event.eventCode === existing.eventCode,
      );
      if (
        !expected ||
        String(existing.createdBy) !== String(expected.createdBy) ||
        String(existing.festival) !== String(settings.id) ||
        existing.title !== expected.title ||
        existing.format !== expected.format ||
        existing.status !== "published"
      ) {
        throw new Error(
          "Existing seed-code event does not match the expected seed data; it was left untouched",
        );
      }
    }

    if (!existingEvents.length && !settings.datesLockedAt) {
      settings.set({
        festivalName: "Festival Platform Demo",
        description: "Seed programme for deployment verification.",
        currency: "PKR",
        festivalStartDate: fixtures.festivalStartDate,
        festivalEndDate: fixtures.festivalEndDate,
        festivalClock: fixtures.festivalClock,
        updatedBy: admin.id,
      });
      await settings.save();
    }

    const existingCodes = new Set(existingEvents.map((event) => event.eventCode));
    for (const event of fixtures.events) {
      if (!existingCodes.has(event.eventCode)) {
        await Event.create(event);
      }
    }

    if (!settings.datesLockedAt) {
      settings.datesLockedAt = new Date();
      settings.updatedBy = admin.id;
      await settings.save();
    }

    console.log(
      `Seed complete: 1 admin, 2 organizers, ${fixtures.events.length} published events.`,
    );
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  require("dotenv").config();
  seedFestival().catch((error) => {
    console.error("Festival seed failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildSeedFixtures, readSeedConfig, seedFestival };
