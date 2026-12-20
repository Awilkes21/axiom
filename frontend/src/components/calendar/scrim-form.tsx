"use client";
import { useState } from "react";
import { createScrim, createScrimPost } from "@/lib/api/endpoints";
import { TeamSearch } from "@/components/team-search";
import { Modal, Problem } from "@/components/ui";
import { useAction } from "@/hooks/use-request";
import { useWorkspace } from "@/components/layout/page-shell";
import { halfHours, localDate, midnight, time, zone, plusDays } from "@/lib/schedule";
import type { Team, CalendarScrim } from "@/types/domain";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";

export function ScrimForm({
  team,
  initial,
  initialSlot,
  close,
  done,
  matches,
  opponent,
}: {
  team: Team;
  initial: Date;
  initialSlot?: string;
  close: () => void;
  done: (date: Date, direct: boolean) => void;
  matches: CalendarScrim[];
  opponent?: Team;
}) {
  const { games, teams } = useWorkspace();
  const [direct, mode] = useState(!!opponent),
    [target, select] = useState(opponent);
  const [date, setDate] = useState(
      localDate(
        halfHours(initial).some((s) => Date.parse(s) > Date.now())
          ? initial
          : plusDays(midnight(), 1),
      ),
    ),
    [start, setStart] = useState(initialSlot ?? "19:00");
  const [notes, edit] = useState(""),
    [hours, duration] = useState(2);
  const { run, busy, error, fail } = useAction();
  useUnsavedChanges(!!notes && !busy);
  const slots = date
    ? halfHours(midnight(date + "T00:00")).filter(
        (s) => Date.parse(s) > Date.now() && new Date(s).getUTCMinutes() % 30 === 0,
      )
    : [];
  const wanted = start.length > 5 ? time(start) : start;
  const iso = slots.find((s) => s === start) ?? slots.find((s) => time(s) >= wanted) ?? slots[0];
  const conflict = matches.find(
    (m) =>
      m.status !== "canceled" &&
      iso &&
      m.scheduledAt >= iso &&
      (direct
        ? m.scheduledAt === iso
        : Date.parse(m.scheduledAt) < Date.parse(iso) + hours * 3600000),
  );
  function dismiss() {
    if (!busy && (!notes || confirm("Discard your notes?"))) close();
  }
  return (
    <Modal title="New scrim" close={dismiss}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!iso || Date.parse(iso) <= Date.now()) return fail("Choose a future time.");
          if (direct) {
            if (!target) return fail("Select an opponent.");
            void run(
              () => createScrim(team.id, target.id, iso),
              () => done(new Date(iso), true),
            );
          } else
            void run(
              () =>
                createScrimPost(
                  team.id,
                  iso,
                  new Date(Date.parse(iso) + hours * 3600000).toISOString(),
                  notes.trim(),
                ),
              () => done(new Date(iso), false),
            );
        }}
      >
        <div className="tabs">
          {["Post an opening", "Invite a team"].map((s, i) => (
            <button
              type="button"
              key={s}
              aria-pressed={direct === !!i}
              onClick={() => {
                mode(!!i);
                fail("");
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <p>
          <b>{team.name}</b> · {games.find((g) => g.id === team.titleId)?.name}
        </p>
        {direct &&
          (target ? (
            <div className="between">
              <b>vs {target.name}</b>
              <button className="link" type="button" onClick={() => select(undefined)}>
                Change
              </button>
            </div>
          ) : (
            <TeamSearch
              label="Opponent"
              title={team.titleId}
              exclude={teams.map((t) => t.id)}
              select={select}
            />
          ))}
        <div className="pair">
          <label>
            Date
            <input
              type="date"
              required
              value={date}
              min={localDate(new Date())}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label>
            Start · {zone(iso)}
            <select required value={iso ?? ""} onChange={(e) => setStart(e.target.value)}>
              {!slots.length && <option value="">No times left</option>}
              {slots.map((s) => (
                <option value={s} key={s}>
                  {time(s)}
                  {new Date(s).getTimezoneOffset() !== new Date(iso ?? s).getTimezoneOffset()
                    ? " " + zone(s)
                    : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!direct && (
          <>
            <label>
              Duration
              <select value={hours} onChange={(e) => duration(+e.target.value)}>
                {[0.5, 1, 1.5, 2, 2.5, 3, 4].map((h) => (
                  <option key={h} value={h}>
                    {h * 60} minutes
                  </option>
                ))}
              </select>
            </label>
            <label>
              Notes (optional)
              <textarea
                placeholder="Maps, server, format…"
                maxLength={500}
                value={notes}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
          </>
        )}
        {conflict && (
          <p className="warn">
            You also have a {conflict.status} scrim against {conflict.opponent.name} at{" "}
            {time(conflict.scheduledAt)}.
          </p>
        )}
        <Problem text={error} />
        <button className="primary" disabled={!iso || busy || (direct && !target)}>
          {busy ? "Saving…" : direct ? "Send invite" : "Post opening"}
        </button>
      </form>
    </Modal>
  );
}
