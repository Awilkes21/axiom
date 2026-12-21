"use client";
import "./planner.css";
import { lineupRole } from "@/lib/practice";
import { useWorkspace } from "@/components/layout/page-shell";
import { useRef, useState } from "react";
import {
  day,
  halfHours,
  localDate,
  midnight,
  plusDays,
  time,
  weekOf,
  zone,
} from "@/lib/schedule";
import { Modal, Problem, Loading } from "@/components/ui";
import { getTeamDetails, getTeamAvailability, updateTeamAvailability } from "@/lib/api/endpoints";
import { useRequest, useAction } from "@/hooks/use-request";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import type { Team, TeamAvailability } from "@/types/domain";

// The API counts UTC days. During the autumn clock change, fetch one
// extra day, then write only the displayed local week.
export function readWeek(teamId: number, start: Date) {
  const days = Math.ceil((+plusDays(start, 7) - +start) / 86400000);
  return getTeamAvailability(teamId, start.toISOString(), days);
}
export function AvailabilityEditor({
  team,
  date,
  close,
  saved,
}: {
  team: Team;
  date: Date;
  close: () => void;
  saved: () => void;
}) {
  const start = midnight(date);
  const result = useRequest(team.id + localDate(start), () => readWeek(team.id, start));
  return result.data ? (
    <Editor start={start} team={team} data={result.data} close={close} saved={saved} />
  ) : (
    <Modal title="My availability" close={close}>
      {result.loading ? <Loading /> : <Problem text={result.error} retry={result.refresh} />}
    </Modal>
  );
}
function Editor({
  team,
  data,
  start,
  close,
  saved,
}: {
  team: Team;
  data: TeamAvailability;
  start: Date;
  close: () => void;
  saved: () => void;
}) {
  const days = weekOf(start);
  const end = plusDays(start, 7).toISOString();
  const original = data.mine.filter((s) => s < end);
  const [mine, set] = useState(() => new Set(original));
  const [period, change] = useState(2);
  const { run, busy, error } = useAction();
  const painting = useRef<boolean | null>(null),
    mouse = useRef(false);
  const last = useRef<string | null>(null);
  const dirty = mine.size !== original.length || original.some((s) => !mine.has(s));
  useUnsavedChanges(dirty && !busy);
  function paint(slot: string, add: boolean) {
    if (busy) return;
    const from = last.current;
    last.current = slot;
    const range =
      from && localDate(from) === localDate(slot)
        ? halfHours(new Date(slot)).filter(
            (s) => (s >= from && s <= slot) || (s >= slot && s <= from),
          )
        : [slot];
    set((prev) => {
      const next = new Set(prev);
      for (const s of range) {
        if (add) next.add(s);
        else next.delete(s);
      }
      return next;
    });
  }
  const times = days.map((d) =>
    halfHours(d).filter((s) => Math.floor(new Date(s).getHours() / 8) === period),
  );
  const { user } = useWorkspace();
  const roster = useRequest("players:" + team.id, () => getTeamDetails(team.id));
  const players = new Set(
    roster.data?.members.filter((m) => lineupRole(m) !== "staff").map((m) => m.accountId),
  );
  const playing = !!user && players.has(user.id);
  const count = new Map(
    data.slots.map((s) => [
      s.startsAt,
      s.availableAccountIds.filter((id) => players.has(id)).length,
    ]),
  );
  return (
    <Modal
      title="My availability"
      wide
      close={() => {
        if (!busy && (!dirty || confirm("Discard your availability changes?"))) close();
      }}
    >
      <div className="stack">
        <div className="between">
          <p>
            <b>{team.name}</b> · {zone()}
          </p>
          <div className="tabs">
            {["00 – 08", "08 – 16", "16 – 24"].map((p, i) => (
              <button key={i} aria-pressed={period === i} onClick={() => change(i)}>
                {p}
              </button>
            ))}
          </div>
        </div>
        <p className="muted">
          Tap or drag to mark half hours. Counts show starters and substitutes.
        </p>
        <Problem text={roster.error} retry={roster.refresh} />
        <div
          className="painter"
          onPointerLeave={() => {
            painting.current = null;
          }}
          onPointerUp={() => {
            painting.current = null;
          }}
        >
          {days.map((d, i) => (
            <div key={i}>
              <b>{day(d.toISOString())}</b>
              {times[i].map((s) => {
                const selected = mine.has(s),
                  n =
                    (count.get(s) ?? 0) +
                    (playing ? Number(selected) - Number(original.includes(s)) : 0);
                return (
                  <button
                    key={s}
                    disabled={busy}
                    aria-label={
                      time(s) + " " + (n || "–") + " available, " + day(s) + " " + zone(s)
                    }
                    aria-pressed={selected}
                    onPointerDown={(e) => {
                      last.current = null;
                      mouse.current = e.pointerType === "mouse";
                      if (mouse.current && e.button === 0) {
                        painting.current = !selected;
                        paint(s, !selected);
                      }
                    }}
                    onPointerEnter={(e) => {
                      if (e.buttons === 1 && painting.current !== null)
                        paint(s, painting.current);
                    }}
                    onClick={(e) => {
                      if (e.detail === 0 || !mouse.current) {
                        last.current = null;
                        paint(s, !selected);
                      }
                    }}
                  >
                    {time(s)}
                    {times[i].length > 16 ? " " + zone(s) : ""} <span>{n || "–"}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <Problem text={error} />
        <div className="between">
          <button
            className="link"
            disabled={!dirty || busy}
            onClick={() => set(new Set(original))}
          >
            Reset changes
          </button>
          <button
            className="primary"
            disabled={!dirty || busy}
            onClick={() =>
              run(
                () =>
                  updateTeamAvailability(team.id, {
                    windowStart: start.toISOString(),
                    windowEnd: end,
                    slots: [...mine],
                  }),
                saved,
              )
            }
          >
            {busy ? "Saving…" : "Save availability"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
