"use client";
import "./planner.css";
import { lineupRole } from "@/lib/practice";
import { useClock } from "@/components/layout/local-clock";
import { useWorkspace } from "@/components/layout/page-shell";
import { useMemo, useRef, useState } from "react";
import {
  day,
  halfHours,
  localDate,
  localPeriod,
  midnight,
  plusDays,
  weekKey,
  weeklyKeys,
  zoneSpan,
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
  initialPeriod,
}: {
  initialPeriod?: number;
  team: Team;
  date: Date;
  close: () => void;
  saved: () => void;
}) {
  const start = midnight(date);
  const result = useRequest(team.id + localDate(start), () => readWeek(team.id, start));
  return result.data ? (
    <Editor
      initialPeriod={initialPeriod}
      start={start}
      team={team}
      data={result.data}
      close={close}
      saved={saved}
    />
  ) : (
    <Modal title="My availability" close={close}>
      {result.loading ? <Loading /> : <Problem text={result.error} retry={result.refresh} />}
    </Modal>
  );
}
type Answer = "yes" | "no" | "clear";
function Editor({
  team,
  data,
  start,
  close,
  saved,
  initialPeriod,
}: {
  initialPeriod?: number;
  team: Team;
  data: TeamAvailability;
  start: Date;
  close: () => void;
  saved: () => void;
}) {
  const { time, periods } = useClock();
  const days = weekOf(start);
  const end = plusDays(start, 7).toISOString();
  const [weekly, toggle] = useState(false);
  const [brush, select] = useState<Answer>("yes");
  const [period, change] = useState(() => {
    if (initialPeriod !== undefined) return initialPeriod;
    const counts = [0, 0, 0];
    for (const slot of data.mine) counts[localPeriod(slot)]++;
    return counts.lastIndexOf(Math.max(...counts));
  });
  const { run, busy, error } = useAction();
  const painting = useRef<Answer | null>(null),
    mouse = useRef(false);
  const last = useRef<string | null>(null);
  const [changes, update] = useState<Map<string, Answer>>(new Map());
  const dirty = changes.size > 0;
  useUnsavedChanges(dirty && !busy);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const slots = useMemo(
    () => weekOf(new Date(data.windowStart)).flatMap(halfHours),
    [data.windowStart],
  );
  const savedZone = data.weekly?.timeZone;
  const foreignKeys = useMemo(
    () => (weekly && savedZone && savedZone !== timeZone ? weeklyKeys(slots, savedZone) : null),
    [weekly, savedZone, timeZone, slots],
  );
  const key = (s: string) => (weekly ? weekKey(s) : s);
  const original = new Map<string, Answer>();
  for (const s of (weekly ? data.weekly?.available : data.mine) ?? []) original.set(s, "yes");
  for (const s of (weekly ? data.weekly?.unavailable : data.unavailable) ?? [])
    original.set(s, "no");
  if (foreignKeys) {
    const saved = new Map(original);
    original.clear();
    slots.forEach((s, i) => {
      const answer = saved.get(foreignKeys[i]);
      if (answer) original.set(weekKey(s), answer);
    });
  }
  const answer = (s: string) => changes.get(key(s)) ?? original.get(key(s)) ?? "clear";
  function mark(list: string[], value: (s: string) => Answer) {
    update((previous) => {
      const next = new Map(previous);
      for (const s of list) {
        if (value(s) === (original.get(key(s)) ?? "clear")) next.delete(key(s));
        else next.set(key(s), value(s));
      }
      return next;
    });
  }
  function paint(slot: string, value: Answer) {
    if (busy) return;
    const from = last.current;
    last.current = slot;
    const range =
      from && localDate(from) === localDate(slot)
        ? halfHours(new Date(slot)).filter(
            (s) => (s >= from && s <= slot) || (s >= slot && s <= from),
          )
        : [slot];
    mark(range, () => value);
  }
  function save(inherit = false) {
    const edits = slots.filter((s) => weekly || changes.has(s));
    const filter = (a: Answer) => edits.filter((s) => answer(s) === a);
    if (inherit && !confirm("Remove this week’s exceptions and use your weekly hours?")) return;
    if (
      weekly &&
      !filter("yes").length &&
      !filter("no").length &&
      !confirm("Remove weekly hours for this team? Individual dates will keep their changes.")
    )
      return;
    void run(
      () =>
        updateTeamAvailability(team.id, {
          windowStart: start.toISOString(),
          windowEnd: end,
          scope: inherit ? "inherit" : weekly ? "weekly" : "changes",
          timeZone,
          slots: filter("yes"),
          unavailable: filter("no"),
          unknown: weekly ? [] : filter("clear"),
        }),
      saved,
    );
  }
  const times = days.map((d) => halfHours(d).filter((s) => localPeriod(s) === period));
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
      <div className="stack availability-editor">
        <div className="between">
          <div className="tabs">
            {["This week", "Weekly hours"].map((name, i) => (
              <button
                key={name}
                aria-pressed={weekly === !!i}
                disabled={busy}
                onClick={() => {
                  if (weekly !== !!i && (!dirty || confirm("Discard your unsaved changes?"))) {
                    update(new Map());
                    toggle(!!i);
                  }
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="tabs">
            {periods.map((p, i) => (
              <button key={i} aria-pressed={period === i} onClick={() => change(i)}>
                {p}
              </button>
            ))}
          </div>
        </div>
        <p className="muted">
          {team.name} · {weekly ? timeZone : zoneSpan(start, end)} ·{" "}
          {weekly
            ? "Repeats each week. Individual dates take priority."
            : "Tap or drag to mark half hours. Counts include starters and subs."}
        </p>
        {weekly && data.weekly && timeZone !== data.weekly.timeZone && (
          <small className="warn">
            Showing this week in local time. Saving changes will move your weekly schedule from{" "}
            {data.weekly.timeZone} to {timeZone}.
          </small>
        )}
        <div className="between">
          <div className="tabs answer-tools">
            {(["yes", "no", "clear"] as const).map((value, i) => (
              <button
                key={value}
                data-answer={value}
                aria-pressed={brush === value}
                onClick={() => select(value)}
              >
                {["Available", "Unavailable", "Clear"][i]}
              </button>
            ))}
          </div>
          {weekly ? (
            <button
              className="link"
              disabled={busy}
              onClick={() =>
                mark(slots, (s) =>
                  data.mine.includes(s) ? "yes" : data.unavailable.includes(s) ? "no" : "clear",
                )
              }
            >
              Copy this week
            </button>
          ) : (
            data.weekly &&
            data.overrideSlots.some((s) => s < end) && (
              <button className="link" disabled={dirty || busy} onClick={() => save(true)}>
                Use weekly hours
              </button>
            )
          )}
        </div>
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
              <b>
                {weekly
                  ? d.toLocaleDateString("en-US", { weekday: "short" })
                  : day(d.toISOString())}
              </b>
              {times[i].map((s) => {
                const value = answer(s),
                  selected = value === "yes",
                  next = brush === value ? "clear" : brush,
                  n =
                    (count.get(s) ?? 0) +
                    (playing ? Number(selected) - Number(data.mine.includes(s)) : 0);
                return (
                  <button
                    key={s}
                    disabled={busy}
                    aria-label={
                      day(s) +
                      " " +
                      time(s) +
                      " " +
                      zone(s) +
                      ", " +
                      (value === "yes"
                        ? "available"
                        : value === "no"
                          ? "unavailable"
                          : "unanswered")
                    }
                    data-answer={value}
                    aria-pressed={value !== "clear"}
                    onPointerDown={(e) => {
                      last.current = null;
                      mouse.current = e.pointerType === "mouse";
                      if (mouse.current && e.button === 0) {
                        painting.current = next;
                        paint(s, next);
                      }
                    }}
                    onPointerEnter={(e) => {
                      if (e.buttons === 1 && painting.current !== null)
                        paint(s, painting.current);
                    }}
                    onClick={(e) => {
                      if (e.detail === 0 || !mouse.current) {
                        last.current = null;
                        paint(s, next);
                      }
                    }}
                  >
                    <time dateTime={s}>
                      {time(s)}
                      {times[i].length > 16 && <small>{zone(s)}</small>}
                    </time>
                    <span>
                      {value === "no" ? "×" : weekly ? (selected ? "✓" : "") : n || "–"}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <Problem text={error} />
        <div className="between paint-actions">
          <button className="link" disabled={!dirty || busy} onClick={() => update(new Map())}>
            Reset changes
          </button>
          {weekly && (
            <button className="subtle" disabled={busy} onClick={() => mark(slots, () => "clear")}>
              Clear all
            </button>
          )}
          <button className="primary" disabled={busy || !dirty} onClick={() => save()}>
            {busy ? "Saving…" : weekly ? "Save weekly hours" : "Save availability"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
