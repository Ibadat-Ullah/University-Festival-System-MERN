function isIntegerInRange(value, minimum, maximum) {
  return Number.isInteger(value) && value >= minimum && value <= maximum;
}

function isKarachiSessionBoundary(value) {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) return false;
  if (value.getUTCSeconds() !== 0 || value.getUTCMilliseconds() !== 0) return false;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const hour = Number(parts.find(({ type }) => type === "hour")?.value);
  const minute = Number(parts.find(({ type }) => type === "minute")?.value);
  return (
    hour >= 9 &&
    (hour < 18 || (hour === 18 && minute === 0)) &&
    (minute === 0 || minute === 30)
  );
}

function karachiDateString(value) {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type) => parts.find(({ type: partType }) => partType === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function isSessionOnKarachiDay(value, day) {
  return isDateOnly(day) && karachiDateString(value) === day;
}

function isDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeReference(value) {
  return typeof value === "string" ? value.trim().toLocaleUpperCase("en-US") : "";
}

module.exports = {
  isDateOnly,
  isIntegerInRange,
  isKarachiSessionBoundary,
  isSessionOnKarachiDay,
  karachiDateString,
  normalizeReference,
};
