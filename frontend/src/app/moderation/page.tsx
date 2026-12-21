"use client";
import { useState } from "react";
import { useWorkspace } from "@/components/layout/page-shell";
import { useClock } from "@/components/layout/local-clock";
import { Title, Empty, Loading, Modal, Problem } from "@/components/ui";
import { useRequest, useAction } from "@/hooks/use-request";
import { day } from "@/lib/schedule";
import {
  getReports,
  decideReport,
  reasons,
  statuses,
  type Case,
  type Incident,
} from "@/lib/feedback";
import "@/components/feedback.css";

export default function Moderation() {
  const { user, notify } = useWorkspace();
  const { time } = useClock();
  const [closed, show] = useState(false);
  const [offset, page] = useState(0);
  const [selected, select] = useState<Case>();
  const queue = useRequest(user?.moderator ? user.id + "-" + closed + "-" + offset : null, () =>
    getReports(closed, offset),
  );
  if (!user) return <Loading />;
  if (!user.moderator) return <Empty>Moderator access required.</Empty>;
  return (
    <section className="stack">
      <Title title="Report queue" hint="Moderation">
        <button className="secondary" onClick={queue.refresh}>
          Refresh
        </button>
      </Title>
      <div className="tabs">
        {[false, true].map((flag) => (
          <button
            key={String(flag)}
            aria-pressed={flag === closed}
            onClick={() => {
              show(flag);
              page(0);
            }}
          >
            {flag ? "Closed" : "Open"}
          </button>
        ))}
      </div>
      {queue.loading ? (
        <Loading />
      ) : queue.error ? (
        <Problem text={queue.error} retry={queue.refresh} />
      ) : !queue.data?.reports.length ? (
        <Empty>No {closed ? "closed" : "open"} reports on this page.</Empty>
      ) : (
        <div>
          {queue.data.reports.map((r) => (
            <article className="row" key={r.id}>
              <div className="grow case-text">
                <span className="overline">
                  #{r.id} · {r.game} · {r.status === "open" ? "Open" : statuses[r.status]}
                </span>
                <h3>
                  {r.opponent} · {reasons[r.reason]}
                </h3>
                <small>
                  Reported by {r.reporter} · {day(r.createdAt)} at {time(r.createdAt)}
                </small>
              </div>
              <button className="secondary" onClick={() => select(r)}>
                {closed ? "Details" : "Review"}
              </button>
            </article>
          ))}
        </div>
      )}
      {(offset > 0 || queue.data?.more) && (
        <div className="between">
          <button className="secondary" disabled={!offset} onClick={() => page(offset - 20)}>
            Previous
          </button>
          <small>Page {1 + offset / 20}</small>
          <button
            className="secondary"
            disabled={!queue.data?.more}
            onClick={() => page(offset + 20)}
          >
            Next
          </button>
        </div>
      )}
      {selected && (
        <Decision
          report={selected}
          closed={closed}
          close={() => select(undefined)}
          done={(status) => {
            select(undefined);
            notify("Report #" + selected.id + " · " + statuses[status]);
            if (offset && status !== "reviewing" && queue.data?.reports.length === 1)
              page(offset - 20);
            else queue.refresh();
          }}
        />
      )}
    </section>
  );
}

function Decision({
  report: r,
  closed,
  close,
  done,
}: {
  report: Case;
  closed: boolean;
  close: () => void;
  done: (status: Incident["status"]) => void;
}) {
  const { time } = useClock();
  const { run, busy, error } = useAction();
  const [note, write] = useState("");
  function decide(status: Incident["status"]) {
    void run(
      () => decideReport(r, status, note.trim()),
      () => done(status),
    );
  }
  return (
    <Modal
      title={"Report #" + r.id}
      close={() => {
        if (!busy && (!note || confirm("Discard decision?"))) close();
      }}
    >
      <div className="stack feedback">
        <div>
          <span className="overline">
            {r.game} · Scrim #{r.scrimId} · {day(r.start)} at {time(r.start)}
          </span>
          <h3>
            {r.opponent} · {reasons[r.reason]}
          </h3>
          <small>
            From {r.reporter} (#{r.reporterId}) about {r.opponent} (#{r.opponentId})
          </small>
        </div>
        <p className="case-text">{r.details}</p>
        {closed ? (
          <section className="rule">
            <h3>{statuses[r.status]}</h3>
            <p className="case-text">{r.decision}</p>
          </section>
        ) : (
          <>
            {r.status === "open" && (
              <button
                className="secondary"
                disabled={busy || !!note}
                onClick={() => decide("reviewing")}
              >
                Mark in review
              </button>
            )}
            <label className="rule">
              Moderator decision
              <textarea
                rows={3}
                maxLength={500}
                value={note}
                onChange={(e) => write(e.target.value)}
                placeholder="Record your findings before closing this report."
              />
              <small>
                Only moderators see this note. Closing a case changes its status without
                penalizing either team.
              </small>
            </label>
            <Problem text={error} />
            <div className="between">
              <button
                className="primary"
                disabled={busy || !note.trim()}
                onClick={() => decide("resolved")}
              >
                Resolve report
              </button>
              <button
                className="secondary"
                disabled={busy || !note.trim()}
                onClick={() => decide("dismissed")}
              >
                Dismiss
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
