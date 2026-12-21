import type { CalendarScrim, TeamMember } from "@/types/domain";

export function midnight(value: Date | string = new Date()) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}
export function plusDays(date: Date, delta: number) {
  const next = new Date(date);
  next.setDate(date.getDate() + delta);
  return next;
}
export function localDate(value: Date | string) {
  const d = new Date(value);
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
}
function pad(n: number) {
  return String(n).padStart(2, "0");
}
export type ClockFormat = "12h" | "24h";

// Fixed-width local keys are for sorting and matching inputs, never display text.
export function wallTime(value: Date | string) {
  const d = new Date(value);
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
}
export function weekKey(value: string) {
  const date = new Date(value);
  return 1 + ((date.getDay() + 6) % 7) + "-" + wallTime(date);
}

// A template is anchored to the zone where it was saved. Project each actual
// instant of the viewed week into that zone before looking up its answer.
export function weeklyKeys(slots: string[], savedZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: savedZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return slots.map((slot) => {
    const parts = formatter.formatToParts(new Date(slot));
    const field = (name: string) => parts.find((p) => p.type === name)!.value;
    return weekdays.indexOf(field("weekday")) + 1 + "-" + field("hour") + ":" + field("minute");
  });
}

// Keep an exact selected instant during the repeated hour in autumn. When
// moving to a new date, find the same local time or the next available slot.
export function startSlot(slots: string[], requested: string) {
  if (slots.includes(requested)) return requested;
  const wanted = requested.includes("T") ? wallTime(requested) : requested;
  return slots.find((s) => wallTime(s) >= wanted) ?? slots[0];
}

function meridiem(hour: number) {
  return hour < 12 ? "AM" : "PM";
}
function clockFace(date: Date, format: ClockFormat) {
  return format === "24h"
    ? wallTime(date)
    : (date.getHours() % 12 || 12) + ":" + pad(date.getMinutes());
}

export function time(value: Date | string, format: ClockFormat = "12h") {
  const date = new Date(value);
  return clockFace(date, format) + (format === "12h" ? " " + meridiem(date.getHours()) : "");
}

export function localPeriod(instant: string) {
  return Math.floor(new Date(instant).getHours() / 8);
}

export function localClock(format: ClockFormat = "12h") {
  const display = (value: Date | string) => time(value, format);
  function hourLabel(hour: number) {
    const h = hour % 24;
    return format === "24h" ? pad(h) + ":00" : (h % 12 || 12) + " " + meridiem(h);
  }
  function timeRange(start: string, end: string, withZone = false) {
    const a = new Date(start),
      b = new Date(end);
    const offsetChange = a.getTimezoneOffset() !== b.getTimezoneOffset();
    const dayDelta = (Date.parse(localDate(b)) - Date.parse(localDate(a))) / 86400000;
    const samePeriod = dayDelta === 0 && meridiem(a.getHours()) === meridiem(b.getHours());
    const first = offsetChange
      ? display(a) + " " + zone(a)
      : samePeriod
        ? clockFace(a, format)
        : display(a);
    return (
      first +
      "–" +
      display(b) +
      (offsetChange || withZone ? " " + zone(b) : "") +
      (dayDelta > 0 ? " (+" + dayDelta + (dayDelta === 1 ? " day)" : " days)") : "")
    );
  }
  const periods = [0, 8, 16].map((hour) => hourLabel(hour) + "–" + hourLabel(hour + 8));
  return { format, time: display, timeRange, periods, hourLabel };
}

export function day(value: Date | string, long = false) {
  return new Date(value).toLocaleDateString("en-US", {
    weekday: long ? "long" : "short",
    month: long ? "long" : "short",
    day: "numeric",
  });
}
export function zone(value?: Date | string) {
  return (
    new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
      .formatToParts(value ? new Date(value) : new Date())
      .find((p) => p.type === "timeZoneName")?.value ?? "Local"
  );
}
export function zoneSpan(first: Date | string, last: Date | string) {
  const a = zone(first),
    b = zone(last);
  return a === b ? a : a + " / " + b;
}

export function halfHours(date: Date) {
  const start = midnight(date),
    end = plusDays(start, 1);
  const slots: string[] = [];
  // Align to the API's UTC boundaries, including in quarter-hour time zones.
  // Walk real instants so repeated or missing local hours survive DST changes.
  const step = 30 * 60 * 1000;
  for (let t = Math.ceil(+start / step) * step; t < +end; t += step)
    slots.push(new Date(t).toISOString());
  return slots;
}
export function weekOf(date: Date) {
  return Array.from({ length: 7 }, (_, d) => plusDays(date, d));
}
export function onDay(matches: CalendarScrim[], date: Date) {
  return matches.filter((m) => localDate(m.scheduledAt) === localDate(date));
}
export function manages(role?: string) {
  return role === "admin" || role === "manager";
}
export function playerName(m: TeamMember) {
  return m.displayName || m.email || "Member " + m.accountId;
}
export function incoming(match: CalendarScrim, id: number) {
  return match.status === "pending" && match.requestedByTeamId !== id;
}
