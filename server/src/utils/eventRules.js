function deriveEventState(event, festivalClock) {
  if (event.status === "draft") return "Draft";
  if (event.status === "cancelled") return "Closed";
  if (event.status !== "published") return "Closed";

  const clock = new Date(festivalClock);
  if (clock < event.startsAt) return "Upcoming";
  if (clock < event.endsAt) return "Open";
  return "Closed";
}

function exceedsConcurrentLimit(candidate, existingIntervals, limit = 2) {
  const points = [];
  for (const interval of [candidate, ...existingIntervals]) {
    points.push(
      { time: new Date(interval.startsAt).getTime(), change: 1 },
      { time: new Date(interval.endsAt).getTime(), change: -1 },
    );
  }

  points.sort((left, right) => left.time - right.time || left.change - right.change);
  let concurrent = 0;
  for (const point of points) {
    concurrent += point.change;
    if (concurrent > limit) return true;
  }
  return false;
}

module.exports = { deriveEventState, exceedsConcurrentLimit };
