import type { Summary, Opponent } from "./feedback";
import type { Reliability } from "./reliability";
import type { PracticeFormat, Team, ScrimPost } from "@/types/domain";

export type Profile = {
  region: string;
  languages: string[];
  servers: string[];
  level: string;
  league: string;
  objectives: string;
  preferences: string;
  formats: number[];
  shareHistory: boolean;
  shareWindows: boolean;
};
export type Club = Team &
  Profile & { levels: string[]; reviews?: Summary | null; reliability?: Reliability | null };
export type Partner = Club & {
  favorite: boolean;
  history: number;
  windows: string[];
  readyPosts: number[];
};
export type Discovery = { mine: Club; teams: Partner[]; openWindows: string[] };
export type TeamProfile = {
  team: Club;
  history: { id: number; scheduledAt: string; format: PracticeFormat; opponents: string[] }[];
};
export type Terms = { start: string; end: string; format: PracticeFormat };
export type RequestRow = Terms & {
  id: number;
  requestingTeamId: number;
  hostTeamId: number;
  opponent: string;
  postId: number;
  status: string;
  busy: boolean;
  message?: string;
  notes?: string;
};
export type Change = Terms & {
  scrimId?: number;
  applicationId?: number;
  postId?: number;
  from: string;
  original: PracticeFormat;
  duration: number;
  participants: number[];
};
export type Offer = {
  id: number;
  teams: { id: number; name: string }[];
  approvals: number[];
  expiresAt: string;
  proposer: number;
  status: string;
  note: string;
  changes: Change[];
  createdAt: string;
};
export type HistoryEntry = Terms & {
  log?: import("./insights").PracticeLog | null;
  feedback?: Opponent[] | null;
  id: number;
  kind: "applications" | "offers" | "scrims";
  opponent: string | null;
  opponentId: number | null;
  status: string;
  note: string | null;
  changes: Change[] | null;
  happened: string;
};
export type Activity = { offers: Offer[]; requests: RequestRow[] };
export type Proposal = {
  teamId: number;
  kind: "scrims" | "applications";
  id: number;
  start: string;
  durationMinutes: number;
  formatId?: number | null;
  note: string;
  previousId?: number;
};

function shared(a: string[] = [], b: string[] = []) {
  return (a ?? []).find((tag) => b?.some((v) => v.toLowerCase() === tag.toLowerCase()));
}
export function supports(team: Club, format: PracticeFormat) {
  if (team.format.id === format.id)
    return (
      team.format.lineupSize === format.lineupSize && team.format.teamCount === format.teamCount
    );
  return format.id !== null && team.formats?.includes(format.id);
}

// Use only the public, thresholded review summary. A missing rating is neutral.
export function reliable(club: Partner) {
  const r = club.reviews;
  return (
    !!r &&
    r.total >= 3 &&
    [r.punctual, r.recommend, r.communication].every((n) => n * 4 >= r.total * 3)
  );
}
export function comparePartners(a: Partner, b: Partner) {
  return (
    Number(!!b.windows.length) - Number(!!a.windows.length) ||
    Number(b.favorite) - Number(a.favorite) ||
    Number(reliable(b)) - Number(reliable(a)) ||
    b.history - a.history ||
    a.name.localeCompare(b.name)
  );
}

// A posted time is evidence of intent. Only verified full-block coverage is
// called ready. Missing profile data contributes no compatibility points.
export function fit(
  mine: Club,
  other: Partner | undefined,
  post: ScrimPost,
  ready: boolean,
  short: number | undefined,
  pending: boolean,
  subsNeeded = 0,
) {
  const concerns: string[] = [];
  if (ready && subsNeeded > 0)
    concerns.push("Needs " + subsNeeded + (subsNeeded === 1 ? " substitute" : " substitutes"));
  if (!ready && short) concerns.push("Short " + short + (short === 1 ? " player" : " players"));
  if (!ready && short === undefined) concerns.push("Lineup not checked yet");
  const reasons: string[] = [];
  let score = 0;
  const add = (n: number, label: string) => {
    score += n;
    reasons.push(label);
  };
  const compatible = supports(mine, post.format);
  const both = ready && !!other?.readyPosts.includes(post.id);
  if (both) add(20, "Both lineups available");
  else if (ready) reasons.push("Your lineup available");
  else if (short !== undefined) score += Math.max(0, 16 - 4 * short);
  if (compatible) add(35, "Matching format");
  if (pending) score -= 30;
  if (other) {
    const server = shared(mine.servers, other.servers);
    if (server) add(14, server + " server");
    else if (mine.servers?.length && other.servers?.length)
      concerns.push("No shared preferred server");
    if (mine.region && mine.region.toLowerCase() === other.region?.toLowerCase())
      add(10, mine.region + " region");
    else if (mine.region && other.region) concerns.push("Different region · " + other.region);
    const level = mine.levels.indexOf(mine.level),
      rival = mine.levels.indexOf(other.level);
    if (level >= 0 && rival >= 0) {
      const delta = Math.abs(level - rival);
      if (delta === 0) add(17, "Same level · " + mine.level);
      else if (delta === 1) add(8, "Adjacent level · " + other.level);
      else {
        score -= 6;
        concerns.push(
          delta + " levels " + (rival > level ? "higher" : "lower") + " · " + other.level,
        );
      }
    }
    const language = shared(mine.languages, other.languages);
    if (language) add(3, "Shared language · " + language);
    if (other.history)
      add(
        Math.min(10, other.history * 3),
        other.history + " previous " + (other.history === 1 ? "booking" : "bookings"),
      );
    if (reliable(other)) add(6, "Strong opponent reviews");
    if (other.favorite) add(12, "Saved partner");
  }
  return { score, reasons, concerns, both, compatible, ready };
}

// Compare coverage first so profile details cannot outweigh a full lineup.
type Fit = ReturnType<typeof fit> | null | undefined;
export function compareFit(a: Fit, b: Fit) {
  return Number(!!b?.ready) - Number(!!a?.ready) || (b?.score ?? 0) - (a?.score ?? 0);
}

export function timeLeft(expires: string, now: number) {
  const mins = Math.ceil((Date.parse(expires) - now) / 60000);
  if (mins <= 0) return "Expired";
  if (mins < 60) return mins + "m left";
  if (mins < 1440) return Math.floor(mins / 60) + "h " + (mins % 60) + "m left";
  return Math.floor(mins / 1440) + "d " + Math.floor((mins % 1440) / 60) + "h left";
}
