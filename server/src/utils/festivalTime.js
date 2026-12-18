const FESTIVAL_TIMEZONE = "Asia/Karachi";

function isValidDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function addDays(dateOnly, days) {
  const [year, month, day] = dateOnly.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function todayInKarachi() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: FESTIVAL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function startOfKarachiDay(dateOnly) {
  return new Date(`${dateOnly}T00:00:00+05:00`);
}

function endOfKarachiDayAtMinutePrecision(dateOnly) {
  return new Date(`${dateOnly}T23:59:00+05:00`);
}

function isMinuteAligned(value) {
  const date = value instanceof Date ? value : new Date(value);
  return (
    Number.isFinite(date.getTime()) &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
}

function getFestivalWindow(startDate) {
  const endDate = addDays(startDate, 2);
  return {
    startDate,
    endDate,
    startsAt: startOfKarachiDay(startDate),
    endsAt: endOfKarachiDayAtMinutePrecision(endDate),
  };
}

module.exports = {
  FESTIVAL_TIMEZONE,
  addDays,
  endOfKarachiDayAtMinutePrecision,
  getFestivalWindow,
  isMinuteAligned,
  isValidDateOnly,
  startOfKarachiDay,
  todayInKarachi,
};
