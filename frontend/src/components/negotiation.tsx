"use client";
import { useState } from "react";
import { Modal, Problem } from "@/components/ui";
import { useWorkspace } from "@/components/layout/page-shell";
import { useClock } from "@/components/layout/local-clock";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { useAction } from "@/hooks/use-request";
import { LineupPreview, previewConflict, usePreviewRoster } from "./calendar/lineup-preview";
import { propose } from "@/lib/api/discovery";
import { day, halfHours, localDate, wallTime, zone } from "@/lib/schedule";
import { endTime, formatLabel } from "@/lib/practice";
import type { Terms, Proposal } from "@/lib/discovery";
import type { Team } from "@/types/domain";

type Props = {
  kind: Proposal["kind"];
  id: number;
  team: Team;
  opponent: string;
  terms: Terms;
  previousId?: number;
  originalStart?: string;
  postId?: number;
  refresh: () => void;
  label?: string;
};
export function OfferButton(props: Props) {
  const [open, show] = useState(false);
  return (
    <>
      <button className="secondary" onClick={() => show(true)}>
        {props.label ?? "Counteroffer"}
      </button>
      {open && <Editor {...props} close={() => show(false)} />}
    </>
  );
}

function Editor({
  team,
  terms,
  opponent,
  id,
  kind,
  previousId,
  originalStart = terms.start,
  postId,
  close,
  refresh,
}: Props & { close: () => void }) {
  const { games, notify } = useWorkspace();
  const { time, timeRange } = useClock();
  const { busy, error, run } = useAction();
  const [start, pick] = useState(terms.start),
    [date, move] = useState(localDate(terms.start)),
    [minutes, duration] = useState((Date.parse(terms.end) - Date.parse(terms.start)) / 60000),
    [note, write] = useState("");
  const [format, change] = useState(terms.format);
  const preview = usePreviewRoster(team.id);
  const modes = [
    terms.format,
    ...(games.find((g) => g.id === team.titleId)?.formats ?? []).filter(
      (f) =>
        f.id !== terms.format.id &&
        (kind === "applications" || f.teamCount === terms.format.teamCount),
    ),
  ];
  const valid = !!start && Date.parse(start) > Date.now() && minutes > 0 && minutes <= 1440;
  const end = valid ? endTime(start, minutes) : "";
  const booked =
    valid &&
    previewConflict({
      context: preview,
      start,
      end,
      scrimId: kind === "scrims" ? id : undefined,
      postId,
    })?.status === "confirmed";
  const deadline = valid && Date.parse(start) < Date.parse(originalStart) ? start : originalStart;
  const changed = start !== terms.start || end !== terms.end || format.id !== terms.format.id;
  const dirty = changed || !!note;
  useUnsavedChanges(dirty && !busy);
  return (
    <Modal
      title="Propose terms"
      close={() => {
        if (!busy && (!dirty || confirm("Discard these terms?"))) close();
      }}
    >
      <form
        className="stack offer-editor"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || !changed || booked) return;
          void run(
            () =>
              propose({
                teamId: team.id,
                id,
                kind,
                previousId,
                start,
                durationMinutes: minutes,
                formatId: format.id,
                note,
              }),
            () => {
              close();
              refresh();
              notify("Offer sent. Track replies in My activity.");
            },
          );
        }}
      >
        <div>
          <b>{opponent}</b>
          <p className="muted">
            {day(terms.start)} · {timeRange(terms.start, terms.end, true)} · {terms.format.name}
          </p>
        </div>
        <div className="pair">
          <label>
            Date
            <input
              type="date"
              required
              min={localDate(new Date())}
              value={date}
              onChange={(e) => {
                const value = e.target.value;
                move(value);
                pick(
                  halfHours(new Date(value + "T00:00")).find(
                    (s) => wallTime(s) === wallTime(start || terms.start),
                  ) ?? "",
                );
              }}
            />
          </label>
          <label>
            Start
            <select required value={start} onChange={(e) => pick(e.target.value)}>
              <option disabled value="">
                Choose time
              </option>
              {halfHours(new Date(date + "T00:00")).map((s) => (
                <option value={s} key={s} disabled={Date.parse(s) <= Date.now()}>
                  {time(s)} {zone(s)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Duration (minutes)
            <input
              required
              type="number"
              min={1}
              max={1440}
              value={minutes || ""}
              onChange={(e) => duration(+e.target.value)}
            />
          </label>
          <label>
            Format
            <select
              value={String(format.id)}
              onChange={(e) => {
                const mode = modes.find((f) => String(f.id) === e.target.value)!;
                change(mode);
                duration(mode.durationMinutes);
              }}
            >
              {modes.map((f) => (
                <option key={String(f.id)} value={String(f.id)}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {valid && (
          <div className="rule">
            <b className="accent">
              {day(start)} · {timeRange(start, end, true)}
            </b>
            <p>{formatLabel(format)}</p>
            <LineupPreview
              context={preview}
              start={start}
              end={end}
              size={format.lineupSize}
              scrimId={kind === "scrims" ? id : undefined}
              postId={postId}
            />
          </div>
        )}
        <label>
          Note (optional)
          <textarea
            value={note}
            maxLength={500}
            onChange={(e) => write(e.target.value)}
            placeholder="What works better for your team?"
          />
        </label>
        <small>
          All teams must approve by {day(deadline)} at {time(deadline)} {zone(deadline)}. The
          schedule stays unchanged until then.
        </small>
        <Problem text={error} />
        <button className="primary" disabled={busy || !valid || !changed || booked}>
          {busy ? "Sending…" : "Send offer"}
        </button>
      </form>
    </Modal>
  );
}
