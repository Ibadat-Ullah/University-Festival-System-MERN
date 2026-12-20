const mongoose = require("mongoose");
const Event = require("../models/Event");
const FestivalSettings = require("../models/FestivalSettings");
const ApiError = require("../utils/ApiError");
const festivalLifecycleService = require("./festivalLifecycleService");
const {
  addDays,
  getFestivalWindow,
  isMinuteAligned,
  isValidDateOnly,
  todayInKarachi,
} = require("../utils/festivalTime");

async function ensureDefaultSettings() {
  return FestivalSettings.findOneAndUpdate(
    { key: "default" },
    { $setOnInsert: { key: "default" } },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true },
  );
}

async function getSettings() {
  const settings = await ensureDefaultSettings();
  return settings.populate("updatedBy", "name");
}

async function updateSettings(input, user) {
  const allowedFields = [
    "festivalName",
    "description",
    "currency",
    "festivalStartDate",
    "festivalClock",
  ];
  rejectUnknownFields(input, allowedFields);

  const values = {};
  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(input, field)) {
      values[field] = input[field];
    }
  }
  if (Object.keys(values).length === 0) {
    throw new ApiError(400, "Provide at least one festival setting to update");
  }

  const settings = await ensureDefaultSettings();
  const dateChange =
    Object.prototype.hasOwnProperty.call(values, "festivalStartDate") &&
    values.festivalStartDate !== settings.festivalStartDate;
  const nextStartDate = values.festivalStartDate ?? settings.festivalStartDate;
  if (dateChange) {
    if (settings.datesLockedAt) {
      throw new ApiError(409, "Festival dates are locked after the first publication");
    }
    if (
      !isValidDateOnly(nextStartDate) ||
      nextStartDate < todayInKarachi()
    ) {
      throw new ApiError(400, "Festival start date must be today or a future Karachi date");
    }

    await ensureExistingEventsFitDateRange(
      settings.id,
      getFestivalWindow(nextStartDate),
    );
    values.festivalEndDate = addDays(nextStartDate, 2);
  }

  const clockProvided = Object.prototype.hasOwnProperty.call(values, "festivalClock");
  if (clockProvided) {
    if (!nextStartDate) {
      throw new ApiError(409, "Configure the first festival date before setting its clock");
    }
    const nextClock = parseClockTimestamp(values.festivalClock);
    if (settings.festivalClock && nextClock < settings.festivalClock) {
      throw new ApiError(400, "Festival clock cannot move backwards");
    }
    values.festivalClock = nextClock;
  } else if (dateChange && !settings.festivalClock) {
    throw new ApiError(400, "Set the initial festival clock when configuring festival dates");
  }

  const clockChanged =
    clockProvided &&
    values.festivalClock.getTime() !== settings.festivalClock?.getTime();
  if (dateChange || clockChanged) {
    const filter = {
      _id: settings.id,
      festivalStartDate: settings.festivalStartDate,
      festivalClock: settings.festivalClock,
    };
    if (dateChange) filter.datesLockedAt = null;
    if (clockChanged && settings.festivalClock) {
      const { festivalClock: nextClock, ...otherValues } = values;
      return mongoose.connection.transaction(async (session) => {
        if (dateChange) {
          await ensureExistingEventsFitDateRange(
            settings.id,
            getFestivalWindow(nextStartDate),
            session,
          );
        }
        const locked = await FestivalSettings.findOneAndUpdate(
          filter,
          {
            $set: otherValues,
            $inc: { registrationLockVersion: 1 },
          },
          {
            new: true,
            runValidators: true,
            session,
            timestamps: false,
          },
        );
        if (!locked) {
          throw new ApiError(
            409,
            "Festival settings changed concurrently; reload and retry",
          );
        }
        return festivalLifecycleService.advanceFestivalClock(
          settings.festivalClock,
          nextClock,
          user.id,
          session,
        );
      });
    }

    return mongoose.connection.transaction(async (session) => {
      if (dateChange) {
        await ensureExistingEventsFitDateRange(
          settings.id,
          getFestivalWindow(nextStartDate),
          session,
        );
      }
      const updated = await FestivalSettings.findOneAndUpdate(
        filter,
        {
          $set: { ...values, updatedBy: user.id },
          $inc: { registrationLockVersion: 1 },
        },
        { new: true, runValidators: true, session, timestamps: false },
      );
      if (!updated) {
        throw new ApiError(
          409,
          "Festival settings changed concurrently; reload and retry",
        );
      }
      return updated;
    });
  }

  settings.set({ ...values, updatedBy: user.id });
  return settings.save();
}

async function advanceClock(input, user) {
  const unknownFields = Object.keys(input).filter(
    (field) => !["minutes", "festivalClock"].includes(field),
  );
  if (unknownFields.length > 0) {
    throw new ApiError(400, `Unsupported clock fields: ${unknownFields.join(", ")}`);
  }
  const hasMinutes = Object.prototype.hasOwnProperty.call(input, "minutes");
  const hasFestivalClock = Object.prototype.hasOwnProperty.call(
    input,
    "festivalClock",
  );
  if (hasMinutes === hasFestivalClock) {
    throw new ApiError(400, "Select a later festival date and time");
  }

  await ensureDefaultSettings();
  return mongoose.connection.transaction(async (session) => {
    const settings = await FestivalSettings.findOne({ key: "default" }).session(
      session,
    );
    if (!settings?.festivalStartDate || !settings.festivalClock) {
      throw new ApiError(409, "Configure festival dates before advancing the clock");
    }

    let nextClock;
    if (hasMinutes) {
      if (!Number.isSafeInteger(input.minutes) || input.minutes < 1) {
        throw new ApiError(400, "Clock advancement must be a positive whole number of minutes");
      }
      nextClock = new Date(
        settings.festivalClock.getTime() + input.minutes * 60 * 1000,
      );
    } else {
      nextClock = parseClockTimestamp(input.festivalClock);
    }
    if (nextClock <= settings.festivalClock) {
      throw new ApiError(400, "Festival clock must advance to a later date and time");
    }

    const locked = await FestivalSettings.findOneAndUpdate(
      { _id: settings._id, festivalClock: settings.festivalClock },
      { $inc: { registrationLockVersion: 1 } },
      { new: true, session, timestamps: false },
    );
    if (!locked) {
      throw new ApiError(409, "Festival clock changed concurrently; reload and retry");
    }

    return festivalLifecycleService.advanceFestivalClock(
      settings.festivalClock,
      nextClock,
      user.id,
      session,
    );
  });
}

async function lockDatesAfterPublication(settingsId) {
  return FestivalSettings.findOneAndUpdate(
    { _id: settingsId, datesLockedAt: null },
    { $set: { datesLockedAt: new Date() } },
    { new: true },
  );
}

async function ensureExistingEventsFitDateRange(settingsId, window, session) {
  let eventQuery = Event.find({ festival: settingsId }).select(
    "startsAt endsAt programDay",
  );
  if (session) eventQuery = eventQuery.session(session);
  const events = await eventQuery;
  const invalidEventExists = events.some(
    ({ startsAt, endsAt, programDay }) =>
      endsAt >= window.startsAt ||
      endsAt <= startsAt ||
      (programDay &&
        (programDay < window.startDate || programDay > window.endDate)),
  );
  if (invalidEventExists) {
    throw new ApiError(
      409,
      "The new festival dates would exclude or invalidate an existing event",
    );
  }
}

function parseClockTimestamp(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  ) {
    throw new ApiError(400, "Festival clock must be an explicit timezone-aware date and time");
  }
  const clock = new Date(value);
  if (!Number.isFinite(clock.getTime()) || !isMinuteAligned(clock)) {
    throw new ApiError(400, "Festival clock must use one-minute precision");
  }
  return clock;
}

function rejectUnknownFields(input, allowedFields) {
  const unknownFields = Object.keys(input).filter(
    (field) => !allowedFields.includes(field),
  );
  if (unknownFields.length > 0) {
    throw new ApiError(400, `Unsupported settings: ${unknownFields.join(", ")}`);
  }
}

module.exports = {
  advanceClock,
  ensureDefaultSettings,
  getSettings,
  lockDatesAfterPublication,
  updateSettings,
};
