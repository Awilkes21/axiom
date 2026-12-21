"use client";
import { Problem } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { getTeamAvailability, getTeamDetails, getUpcomingScrims } from "@/lib/api/endpoints";
import { conflict, coverageFor, lineupLabel, matchName } from "@/lib/practice";
import { LineupDetail } from "./best-times";

export function usePreviewRoster(teamId: number) {
  const roster = useRequest("roster:" + teamId, () => getTeamDetails(teamId));
  const calendar = useRequest("matches:" + teamId, () => getUpcomingScrims(teamId));
  useRealtimeEvents((e) => {
    if (e.type === "lineup:updated" && e.teamId === teamId) roster.refresh();
    if (e.type.startsWith("scrim:")) calendar.refresh();
  });
  return { teamId, roster, calendar };
}
type Props = {
  context: ReturnType<typeof usePreviewRoster>;
  start: string;
  end: string;
  size: number;
  scrimId?: number;
  postId?: number;
};
export function previewConflict({ context, start, end, postId, scrimId }: Omit<Props, "size">) {
  const matches = context.calendar.data?.scrims ?? [];
  const skip = scrimId ?? (postId ? matches.find((m) => m.postId === postId)?.id : undefined);
  return conflict(matches, start, end, skip);
}
export function LineupPreview({
  context: { teamId, roster, calendar },
  start,
  end,
  size,
  scrimId,
  postId,
}: Props) {
  // Two UTC days cover the entire block even when it crosses a local DST change.
  const from = new Date(start).toISOString().slice(0, 10) + "T00:00:00Z";
  const hours = useRequest(teamId + from, () => getTeamAvailability(teamId, from, 2), 120);
  useRealtimeEvents((e) => {
    if (e.teamId === teamId && (e.type === "availability:updated" || e.type === "lineup:updated"))
      hours.refresh();
  });
  const members = roster.data?.members;
  const value = members && hours.data && coverageFor(members, hours.data, size)(start, end);
  const clash = previewConflict({
    context: { teamId, roster, calendar },
    start,
    end,
    scrimId,
    postId,
  });
  const error = hours.error || roster.error || calendar.error;
  const needed = value ? Math.max(0, value.size - value.starters.length) : 0;
  return (
    <div className="lineup-preview" aria-live="polite">
      {clash && (
        <p className="warn">
          {clash.status === "confirmed" ? "Already booked" : "Pending invitation"} ·{" "}
          {matchName(clash)}
        </p>
      )}
      {error ? (
        <Problem
          text={error}
          retry={() => {
            hours.refresh();
            roster.refresh();
            calendar.refresh();
          }}
        />
      ) : !value ? (
        <small>
          {hours.loading || roster.loading
            ? "Checking lineup…"
            : "Lineup unavailable for this block."}
        </small>
      ) : (
        <details>
          <summary>
            <b className={value.ready ? "accent" : "warn"}>
              {!value.ready
                ? "Short " + (needed - value.subs.length)
                : needed
                  ? "Needs " + needed + (needed === 1 ? " sub" : " subs")
                  : "Full lineup"}
            </b>{" "}
            · {lineupLabel(value)}
          </summary>
          <LineupDetail lineup={value} />
        </details>
      )}
    </div>
  );
}
