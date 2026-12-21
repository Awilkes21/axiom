// The client expands weekly dates in the manager's local time zone. Allow the
// UTC offset to change at daylight saving boundaries without drifting each week.
export function weeklyStarts(first, additional = []) {
  if (!Array.isArray(additional) || additional.length > 7) return null;
  const dates = [first, ...additional];
  const week = 7 * 86400000;
  for (const [i, date] of dates.entries()) {
    if (typeof date !== "string" || !Number.isFinite(Date.parse(date))) return null;
    const shift = Date.parse(date) - Date.parse(first) - i * week;
    if (Math.abs(shift) > 2 * 3600000 || shift % 1800000 !== 0) return null;
  }
  return dates.map((date) => new Date(date).toISOString());
}

export function bookingConflict(res) {
  return res.status(409).json({
    message: "A team already has a confirmed scrim during this time. Choose a different slot.",
  });
}
