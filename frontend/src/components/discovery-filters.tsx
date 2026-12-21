"use client";
import { useState } from "react";
import { useWorkspace } from "@/components/layout/page-shell";
import { defaults, formatKey, readPreferences, type Preferences } from "@/lib/browse";
import type { Discovery } from "@/lib/discovery";
import type { PracticeFormat } from "@/types/domain";

export function useBrowseFilters(key: string, temporary: boolean) {
  const { notify } = useWorkspace();
  const [saved, remember] = useState(() => {
    try {
      return readPreferences(localStorage.getItem(key));
    } catch {
      return defaults;
    }
  });
  const [prefs, set] = useState(temporary ? defaults : saved);
  const [expanded, expand] = useState(false);
  const changed = JSON.stringify(prefs) !== JSON.stringify(saved);
  const stored = Object.values(saved).some(Boolean);
  function save(next: Preferences) {
    try {
      const active = Object.values(next).some(Boolean);
      if (active) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
      remember(next);
      notify(active ? "Browse filters saved on this device." : "Saved filters removed.");
    } catch {
      notify("This browser could not save filters.");
    }
  }
  return { prefs, set, saved, stored, changed, save, expanded, expand };
}
export function DiscoveryFilters({
  state,
  discovery,
  modes,
}: {
  state: ReturnType<typeof useBrowseFilters>;
  discovery?: Discovery;
  modes: PracticeFormat[];
}) {
  const { prefs, set, changed, stored, saved, save } = state;
  const teams = discovery?.teams ?? [];
  const choices = (values: string[]) =>
    [...new Map(values.filter(Boolean).map((v) => [v.toLowerCase(), v])).values()].sort();
  const formats = [
    ...new Map([...modes, ...teams.map((t) => t.format)].map((f) => [formatKey(f), f])).values(),
  ];
  const fields = [
    ["region", "Region", choices(teams.map((t) => t.region))],
    ["level", "Level", discovery?.mine.levels ?? []],
    ["server", "Server", choices(teams.flatMap((t) => t.servers))],
    ["format", "Format", formats.map(formatKey)],
  ] as const;
  return (
    <div className="preference-bar" id="browse-options">
      <div className="preference-fields">
        {fields.map(([field, label, values]) => (
          <label key={field}>
            {label}
            <select
              value={prefs[field]}
              onChange={(e) => set({ ...prefs, [field]: e.target.value })}
            >
              <option value="">Any {label.toLowerCase()}</option>
              {prefs[field] && !values.includes(prefs[field]) && (
                <option value={prefs[field]}>
                  {field === "format" ? "Previous format" : prefs[field]} · Unavailable
                </option>
              )}
              {values.map((v) => (
                <option key={v} value={v}>
                  {field === "format" ? formats.find((f) => formatKey(f) === v)?.name : v}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="between">
        <small>
          {stored && !changed
            ? "Saved for this team on this device."
            : "Dates and searches only apply to this visit."}
        </small>
        <div className="actions">
          {stored && changed && (
            <button className="link" onClick={() => set(saved)}>
              Restore saved
            </button>
          )}
          {stored && (
            <button
              className="subtle"
              onClick={() => {
                save(defaults);
                set(defaults);
              }}
            >
              Forget filters
            </button>
          )}
          {changed && Object.values(prefs).some(Boolean) && (
            <button className="link" onClick={() => save(prefs)}>
              {stored ? "Update saved filters" : "Save filters"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
