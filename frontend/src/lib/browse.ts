import type { Partner } from "./discovery";
import type { PracticeFormat } from "@/types/domain";

export const defaults = {
  region: "",
  level: "",
  format: "",
  server: "",
  full: false,
  shared: false,
  favorites: false,
};
export type Preferences = typeof defaults;
export function readPreferences(raw: string | null): Preferences {
  const clean = { ...defaults };
  try {
    const stored = JSON.parse(raw ?? "null");
    for (const key of Object.keys(clean) as (keyof Preferences)[]) {
      if (typeof stored?.[key] === typeof clean[key])
        Object.assign(clean, { [key]: stored[key] });
    }
  } catch {
    /* Ignore a damaged or older saved preference. */
  }
  return clean;
}
export function formatKey(f: PracticeFormat) {
  return f.id == null ? "open-" + f.lineupSize + "-" + f.teamCount : String(f.id);
}
export function matchesPreferences(p: Preferences, club?: Partner, opening?: PracticeFormat) {
  if (p.favorites && !club?.favorite) return false;
  if (p.level && club?.level !== p.level) return false;
  if (p.region && club?.region.toLowerCase() !== p.region.toLowerCase()) return false;
  if (p.server && !club?.servers.some((s) => s.toLowerCase() === p.server.toLowerCase()))
    return false;
  if (opening) return !p.format || formatKey(opening) === p.format;
  return (
    !!club &&
    (!p.shared || club.windows.length > 0) &&
    (!p.format ||
      formatKey(club.format) === p.format ||
      club.formats.some((id) => String(id) === p.format))
  );
}
