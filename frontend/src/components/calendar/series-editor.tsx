"use client";
import { useState } from "react";
import { Modal, Problem, Loading } from "@/components/ui";
import { useClock } from "@/components/layout/local-clock";
import { useWorkspace } from "@/components/layout/page-shell";
import { useRequest, useAction } from "@/hooks/use-request";
import { changePractice, readPractice, type Occurrence } from "@/lib/api/endpoints";
import { localDate, day, halfHours, plusDays, wallTime, zone } from "@/lib/schedule";
import { LineupPreview, usePreviewRoster } from "./lineup-preview";
import { endTime } from "@/lib/practice";

type Props = { id: number; kind: "posts" | "scrims"; series: boolean; refresh: () => void };
export function ManagePractice({ id, kind, series, refresh }: Props) {
  const [open, show] = useState(false);
  const key = kind + "/" + id;
  const request = useRequest(open ? key : null, () => readPractice(key));
  const { notify } = useWorkspace();
  return (
    <>
      <button className="secondary" onClick={() => show(true)}>
        {series ? "Manage series" : kind === "posts" ? "Manage opening" : "Manage scrim"}
      </button>
      {open &&
        (request.data ? (
          <Editor
            dates={request.data.dates}
            teamId={request.data.teamId}
            id={id}
            path={key}
            close={() => show(false)}
            done={(message) => {
              show(false);
              refresh();
              notify(message);
            }}
          />
        ) : (
          <Modal title="Manage practice" close={() => show(false)}>
            {request.loading ? (
              <Loading />
            ) : (
              <Problem text={request.error} retry={request.refresh} />
            )}
          </Modal>
        ))}
    </>
  );
}

function Editor({
  teamId,
  id,
  path,
  dates,
  close,
  done,
}: {
  id: number;
  path: string;
  teamId: number;
  dates: Occurrence[];
  close: () => void;
  done: (msg: string) => void;
}) {
  const { time, timeRange } = useClock();
  const preview = usePreviewRoster(teamId);
  const selected = dates.find((d) => d.id === id)!;
  const { games } = useWorkspace();
  const formats = (games.find((g) => g.id === selected.titleId)?.formats ?? []).filter(
    (f) => path.startsWith("posts/") || f.teamCount === 2,
  );
  const [formatId, mode] = useState(0);
  const [all, repeat] = useState(false);
  const [date, setDate] = useState(localDate(selected.start));
  const [start, pick] = useState(selected.start);
  const [duration, change] = useState(
    (Date.parse(selected.end) - Date.parse(selected.start)) / 60000,
  );
  const { run, busy, error, fail } = useAction();
  const targets = all ? dates : [selected];
  const shift = (Date.parse(date) - Date.parse(localDate(selected.start))) / 86400000;
  const schedule = targets.map((d) => {
    const newDay = plusDays(new Date(d.start), shift);
    const slot =
      d.id === id
        ? start
        : start === selected.start
          ? d.start
          : halfHours(newDay).find((s) => wallTime(s) === wallTime(start));
    return { ...d, start: slot ?? "" };
  });
  const invalid = schedule.some((d) => !d.start || Date.parse(d.start) <= Date.now());
  const confirmed = targets.some((d) => d.status === "confirmed");
  const changed =
    (confirmed && formatId > 0 && targets.some((d) => d.format.id !== formatId)) ||
    schedule.some(
      (d, i) =>
        d.start !== targets[i].start ||
        Date.parse(d.end) - Date.parse(d.start) !== duration * 60000,
    );
  const count = targets.length;
  const summary = count === 1 ? "this date" : count + " upcoming dates";
  function save(cancel: boolean) {
    if (
      !confirm(
        (cancel ? "Cancel " : confirmed ? "Propose a change to " : "Reschedule ") +
          summary +
          "?" +
          (confirmed ? " This affects all booked teams." : ""),
      )
    )
      return;
    void run(
      () =>
        changePractice(path, {
          scope: all ? "series" : "one",
          action: cancel ? "cancel" : "edit",
          durationMinutes: duration,
          formatId: confirmed && !cancel && formatId ? formatId : undefined,
          dates: schedule.map(({ id, revision, start }) => ({ id, revision, start })),
        }),
      ({ count, offerId }) =>
        done(
          offerId
            ? "Change proposed. Track approvals in My activity."
            : (count === 1 ? "1 date" : count + " dates") +
                (cancel ? " canceled." : " rescheduled."),
        ),
    );
  }
  return (
    <Modal
      title={dates.length > 1 ? "Manage series" : "Manage practice"}
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save(false);
        }}
      >
        {dates.length > 1 && (
          <div className="tabs">
            {["This date", "All upcoming (" + dates.length + ")"].map((label, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={all === !!i}
                onClick={() => {
                  repeat(!!i);
                  fail("");
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="pair">
          <label>
            {all ? "Move selected date to" : "Date"}
            <input
              required
              type="date"
              min={localDate(new Date())}
              value={date}
              onChange={(e) => {
                const value = e.target.value;
                setDate(value);
                pick(
                  halfHours(new Date(value + "T00:00")).find(
                    (s) => wallTime(s) === wallTime(start),
                  ) ?? "",
                );
              }}
            />
          </label>
          <label>
            Start
            <select required value={start} onChange={(e) => pick(e.target.value)}>
              <option value="" disabled>
                Choose time
              </option>
              {halfHours(new Date(date + "T00:00")).map((s) => (
                <option key={s} value={s}>
                  {time(s)} {zone(s)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Duration in minutes
          <input
            type="number"
            min={1}
            max={1440}
            required
            value={duration || ""}
            onChange={(e) => change(Number(e.target.value))}
          />
        </label>
        {confirmed && formats.some((f) => targets.some((t) => t.format.id !== f.id)) && (
          <label>
            Format
            <select value={formatId} onChange={(e) => mode(+e.target.value)}>
              <option value={0}>
                {all ? "Keep each date’s format" : selected.format.name + " · Current"}
              </option>
              {formats
                .filter((f) => targets.some((t) => t.format.id !== f.id))
                .map((f) => (
                  <option key={f.id} value={f.id!}>
                    {f.name} · {f.lineupSize} per team · {f.teamCount} teams
                  </option>
                ))}
            </select>
          </label>
        )}
        <div className="rows">
          {schedule.map((d, i) => (
            <div className="review-date" key={d.id}>
              <div className="row between">
                <small>
                  {day(targets[i].start)} · {time(targets[i].start)} · {d.status}
                </small>
                <b>
                  {d.start
                    ? day(d.start) + " · " + timeRange(d.start, endTime(d.start, duration), true)
                    : "Choose another time"}
                </b>
              </div>
              {d.start && duration > 0 && duration <= 1440 && (
                <LineupPreview
                  context={preview}
                  start={d.start}
                  end={endTime(d.start, duration)}
                  size={
                    (formats.find((f) => confirmed && f.id === formatId) ?? d.format).lineupSize
                  }
                  {...(path.startsWith("posts/") ? { postId: d.id } : { scrimId: d.id })}
                />
              )}
            </div>
          ))}
        </div>
        {confirmed && (
          <small>
            The current booking stays in place until every team approves the new schedule.
          </small>
        )}
        {path.startsWith("posts/") && (
          <small>Pending applications for changed dates will be withdrawn.</small>
        )}
        <Problem
          text={
            error || (invalid ? "Choose future times that exist on every selected date." : "")
          }
        />
        <div className="between">
          <button type="button" className="subtle" disabled={busy} onClick={() => save(true)}>
            Cancel {count === 1 ? "date" : count + " dates"}
          </button>
          <button className="primary" disabled={busy || invalid || !changed}>
            {busy
              ? "Saving…"
              : confirmed
                ? "Propose change"
                : count === 1
                  ? "Save changes"
                  : "Update " + count + " dates"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
