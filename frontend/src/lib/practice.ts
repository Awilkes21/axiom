import type {
  PracticeFormat,
  CalendarScrim,
  ScrimPost,
  TeamAvailability,
  TeamMember,
} from "@/types/domain";

const halfHour = 30 * 60000;
export const durations = [30, 60, 90, 120, 150, 180, 240];

export function lineupRole(member: TeamMember) {
  return (
    member.lineupRole ??
    (member.role === "player" ? "starter" : member.role === "sub" ? "sub" : "staff")
  );
}

export function lengths(format: PracticeFormat) {
  return [...new Set([...durations, format.durationMinutes])].sort((a, b) => a - b);
}
export function matchName(m: CalendarScrim) {
  return m.format.teamCount > 2
    ? m.format.name + " · " + m.participants.length + "/" + m.format.teamCount
    : m.opponent.name;
}
export function formatLabel(format: PracticeFormat) {
  return format.name + " · " + format.lineupSize + " per team · " + format.teamCount + " teams";
}

export function endTime(start: string, minutes: number) {
  return new Date(Date.parse(start) + minutes * 60000).toISOString();
}

export function scrimEnd(m: CalendarScrim) {
  return m.endsAt ?? endTime(m.scheduledAt, 120);
}

// Half-open intervals permit back-to-back practice. Confirmed bookings always
// take precedence over pending invites, even when an invite starts earlier.
export function conflict(matches: CalendarScrim[], start: string, end: string, except?: number) {
  const overlap = matches.filter(
    (m) =>
      m.id !== except && m.status !== "canceled" && m.scheduledAt < end && scrimEnd(m) > start,
  );
  return overlap.find((m) => m.status === "confirmed") ?? overlap[0];
}

// Work with the intersection of individual responses. Different players
// covering successive half hours cannot be counted as a single lineup.
export function coverageFor(members: TeamMember[], data: TeamAvailability, size: number) {
  const slots = new Map(
    data.slots.map((s) => [
      Date.parse(s.startsAt),
      { yes: new Set(s.availableAccountIds), no: new Set(s.unavailableAccountIds) },
    ]),
  );
  return (start: string, end: string) => {
    const first = Math.floor(Date.parse(start) / halfHour) * halfHour;
    const last = Date.parse(end);
    if (
      first < Date.parse(data.windowStart) ||
      last > Date.parse(data.windowEnd) ||
      !(first < last)
    )
      return;
    const partial: TeamMember[] = [],
      unanswered: TeamMember[] = [],
      unavailable: TeamMember[] = [];
    const present = members.filter((m) => {
      let complete = true,
        replied = false;
      for (let t = first; t < last; t += halfHour) {
        const slot = slots.get(t);
        if (slot?.no.has(m.accountId)) {
          if (lineupRole(m) !== "staff") unavailable.push(m);
          return false;
        }
        if (!slot?.yes.has(m.accountId)) complete = false;
        else replied = true;
      }
      if (!complete && lineupRole(m) !== "staff") {
        unanswered.push(m);
        if (replied) partial.push(m);
      }
      return complete;
    });
    const starters = present.filter((m) => lineupRole(m) === "starter");
    const subs = present.filter((m) => lineupRole(m) === "sub");
    const staff = present.filter((m) => lineupRole(m) === "staff");
    const missing = members.filter((m) => lineupRole(m) === "starter" && !present.includes(m));
    const ready = starters.length + subs.length >= size;
    return { starters, subs, staff, missing, size, ready, unavailable, unanswered, partial };
  };
}
export type Coverage = NonNullable<ReturnType<ReturnType<typeof coverageFor>>>;
export function lineupLabel(c: Coverage) {
  return (
    Math.min(c.size, c.starters.length) +
    "/" +
    c.size +
    (c.size === 1 ? " starter · " : " starters · ") +
    c.subs.length +
    (c.subs.length === 1 ? " sub" : " subs") +
    (!c.ready && c.unanswered.length ? " · " + c.unanswered.length + " awaiting reply" : "")
  );
}
export type PracticeWindow = {
  start: string;
  end: string;
  lineup: Coverage;
  openings: ScrimPost[];
  pending?: CalendarScrim;
};

export function byFit(a: PracticeWindow, b: PracticeWindow) {
  const { lineup: x } = a,
    { lineup: y } = b;
  return (
    Number(y.ready) - Number(x.ready) ||
    Math.min(y.size, y.starters.length) - Math.min(x.size, x.starters.length) ||
    Number(!!a.pending) - Number(!!b.pending) ||
    b.openings.length - a.openings.length ||
    y.subs.length - x.subs.length ||
    y.staff.filter((m) => m.role === "coach").length -
      x.staff.filter((m) => m.role === "coach").length ||
    a.start.localeCompare(b.start)
  );
}

export function practiceWindows(
  starts: string[],
  minutes: number,
  coverage: ReturnType<typeof coverageFor>,
  matches: CalendarScrim[],
  posts: ScrimPost[],
  now: number,
) {
  const windows: PracticeWindow[] = [];
  for (const start of starts) {
    if (Date.parse(start) <= now) continue;
    const end = endTime(start, minutes);
    const pending = conflict(matches, start, end);
    if (pending?.status === "confirmed") continue;
    const lineup = coverage(start, end);
    if (!lineup || (!lineup.starters.length && !lineup.subs.length)) continue;
    const openings = posts.filter(
      (p) => p.status === "open" && !p.hostBusy && p.startsAt === start && p.endsAt === end,
    );
    windows.push({ start, end, lineup, openings, pending });
  }
  return windows.sort(byFit);
}

export function weeklyDates(first: string, count: number) {
  const start = new Date(first);
  const starts = [first];
  for (let i = 1; i < count; i++) {
    const next = new Date(start);
    next.setDate(start.getDate() + 7 * i);
    // Never silently move practice through a missing hour in spring.
    if (next.getHours() !== start.getHours() || next.getMinutes() !== start.getMinutes())
      return [];
    starts.push(next.toISOString());
  }
  return starts;
}

export function regularOpponents(matches: CalendarScrim[]) {
  const teams = new Map<number, { id: number; name: string; count: number; last: string }>();
  for (const match of matches) {
    if (match.status !== "confirmed") continue;
    if (match.format?.teamCount > 2) continue;
    const opponent = match.opponent;
    const t = teams.get(opponent.id) ?? { ...opponent, count: 0, last: "" };
    t.count++;
    if (t.last < match.scheduledAt) t.last = match.scheduledAt;
    teams.set(t.id, t);
  }
  return Array.from(teams.values()).sort(
    (a, b) => b.count - a.count || b.last.localeCompare(a.last),
  );
}
