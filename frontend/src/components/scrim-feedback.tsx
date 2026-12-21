"use client";
import { useState } from "react";
import { Modal, Problem } from "./ui";
import { useClock } from "./layout/local-clock";
import { useAction } from "@/hooks/use-request";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { day } from "@/lib/schedule";
import type { HistoryEntry } from "@/lib/discovery";
import { reasons, statuses, submitFeedback, type Opponent, type Review } from "@/lib/feedback";
import "./feedback.css";

const questions = {
  recommend: "Would you scrim again?",
  punctual: "Ready on time?",
  communication: "Clear communication?",
};
export function ScrimFeedback({
  team,
  item,
  close,
  done,
  showReport,
}: {
  team: number;
  item: HistoryEntry;
  close: () => void;
  done: (text: string) => void;
  showReport: boolean;
}) {
  const opponents = item.feedback!;
  const initial = showReport ? opponents.find((o) => o.report) : opponents.find((o) => !o.review);
  const [opponent, setOpponent] = useState<Opponent>(initial ?? opponents[0]);
  const [report, show] = useState(showReport);
  const { timeRange } = useClock();
  const [review, setReview] = useState<Partial<Review>>(opponent.review ?? {});
  const [reason, choose] = useState("");
  const [details, describe] = useState("");
  const { busy, error, fail, run } = useAction();
  const dirty = !!(
    details ||
    reason ||
    JSON.stringify(review) !== JSON.stringify(opponent.review ?? {})
  );
  useUnsavedChanges(dirty && !busy);
  const discard = () => !busy && (!dirty || confirm("Discard unsaved feedback?"));
  function submit(action: "review" | "report" | "remove") {
    if (action === "remove" && !confirm("Remove your team’s review and private note?")) return;
    void run(
      () =>
        submitFeedback(
          team,
          item.id,
          opponent.id,
          action,
          action === "remove"
            ? undefined
            : action === "review"
              ? review
              : { reason, details: details.trim() },
        ),
      (result) =>
        done(
          action === "report"
            ? "Report #" + result.id + " submitted."
            : action === "remove"
              ? "Review removed."
              : "Team review saved.",
        ),
    );
  }
  const incident = opponent.report;
  return (
    <Modal
      title="Scrim feedback"
      close={() => {
        if (discard()) close();
      }}
    >
      <div className="stack feedback">
        <div>
          {opponents.length > 1 ? (
            <label>
              Opponent
              <select
                value={opponent.id}
                disabled={busy}
                onChange={(e) => {
                  if (!discard()) return;
                  const next = opponents.find((o) => o.id === Number(e.target.value))!;
                  setOpponent(next);
                  setReview(next.review ?? {});
                  choose("");
                  describe("");
                  fail("");
                }}
              >
                {opponents.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.review ? " · Reviewed" : ""}
                    {o.report ? " · Reported" : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <h3>{opponent.name}</h3>
          )}
          <small>
            {day(item.start, true)} · {timeRange(item.start, item.end, true)} · {item.format.name}
          </small>
        </div>
        <div className="tabs">
          {[false, true].map((flag) => (
            <button
              key={String(flag)}
              aria-pressed={report === flag}
              onClick={() => {
                if (flag === report || !discard()) return;
                show(flag);
                fail("");
                setReview(opponent.review ?? {});
                describe("");
                choose("");
              }}
            >
              {flag ? (incident ? "Report #" + incident.id : "Report an issue") : "Team review"}
            </button>
          ))}
        </div>
        {report ? (
          incident ? (
            <section className="stack">
              <div className="between">
                <h3>{reasons[incident.reason]}</h3>
                <strong className="accent">{statuses[incident.status]}</strong>
              </div>
              <p className="case-text">{incident.details}</p>
              <small>
                Your managers and platform moderators can see this report. Its status is private.
              </small>
            </section>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                submit("report");
              }}
            >
              <small>
                Only your team’s managers and platform moderators can see this report. It won’t
                change the opponent’s review summary.
              </small>
              <label>
                Reason
                <select
                  disabled={busy}
                  required
                  value={reason}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Select a reason</option>
                  {Object.entries(reasons).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                What happened?
                <textarea
                  required
                  disabled={busy}
                  rows={4}
                  maxLength={1500}
                  placeholder="Include relevant times and events. Leave out personal information."
                  value={details}
                  onChange={(e) => describe(e.target.value)}
                />
                <small>
                  {details.trim().length < 10
                    ? "At least 10 characters"
                    : details.length + " / 1,500"}
                </small>
              </label>
              <Problem text={error} />
              <button
                className="primary"
                disabled={busy || !reason || details.trim().length < 10}
              >
                {busy ? "Submitting…" : "Submit private report"}
              </button>
            </form>
          )
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              submit("review");
            }}
          >
            <div>
              {(Object.keys(questions) as (keyof typeof questions)[]).map((key) => (
                <div
                  className="review-question"
                  key={key}
                  role="group"
                  aria-label={questions[key]}
                >
                  <b>{questions[key]}</b>
                  <div>
                    {[true, false].map((choice) => (
                      <button
                        key={String(choice)}
                        className="secondary"
                        type="button"
                        disabled={busy}
                        aria-pressed={review[key] === choice}
                        onClick={() => setReview({ ...review, [key]: choice })}
                      >
                        {choice ? "Yes" : "No"}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <small>
              Only your latest review counts toward this opponent’s summary. It appears after
              three different teams contribute.
            </small>
            <label>
              Private note for your managers
              <textarea
                value={review.note ?? ""}
                disabled={busy}
                maxLength={500}
                placeholder="Optional notes for your next booking"
                onChange={(e) => setReview({ ...review, note: e.target.value })}
              />
            </label>
            <Problem text={error} />
            <div className="between">
              <button
                className="primary"
                disabled={
                  busy ||
                  !dirty ||
                  [review.recommend, review.punctual, review.communication].includes(undefined)
                }
              >
                {busy ? "Saving…" : opponent.review ? "Update review" : "Save review"}
              </button>
              {opponent.review && (
                <button
                  className="danger"
                  type="button"
                  disabled={busy}
                  onClick={() => submit("remove")}
                >
                  Remove review
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
