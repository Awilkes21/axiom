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
export function time(value: Date | string) {
  const d = new Date(value);
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
}
export function day(value: Date | string, long = false) {
  return new Date(value).toLocaleDateString("en-US", {
    weekday: long ? "long" : "short",
    month: long ? "long" : "short",
    day: "numeric",
  });
}
export function zone(value?: string) {
  return (
    new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
      .formatToParts(value ? new Date(value) : new Date())
      .find((p) => p.type === "timeZoneName")?.value ?? "Local"
  );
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
