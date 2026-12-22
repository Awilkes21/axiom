import { percent, replyTime, type Reliability } from "@/lib/reliability";
import "./reliability.css";

export function ReliabilityStats({ data }: { data?: Reliability | null }) {
  const replies = data?.responses;
  const dates = data?.bookings;
  return (
    <section className="team-reliability" aria-label="Scheduling reliability">
      <div className="between">
        <h3>Reliability</h3>
        <small>Last 90 days</small>
      </div>
      {replies || dates ? (
        <dl>
          <div>
            <dt>Reply rate</dt>
            <dd>{replies ? percent(replies.replies, replies.requests) : "—"}</dd>
            <small>
              {replies
                ? replies.replies + " of " + replies.requests + " requests"
                : "More data needed"}
            </small>
          </div>
          <div>
            <dt>Response time</dt>
            <dd>{replyTime(replies?.medianSeconds ?? null)}</dd>
            <small>
              {replies?.medianSeconds != null ? "Median first reply" : "More data needed"}
            </small>
          </div>
          <div>
            <dt>Team cancellations</dt>
            <dd>{dates ? percent(dates.canceled, dates.bookings) : "—"}</dd>
            <small>
              {dates
                ? dates.canceled + " of " + dates.bookings + " bookings"
                : "More data needed"}
            </small>
          </div>
        </dl>
      ) : (
        <small>Waiting for enough requests or bookings across different opponents.</small>
      )}
      <details>
        <summary>How reliability works</summary>
        <p>
          Each rate needs five requests or bookings across three opponents. A missing rate means
          there’s too little data.
        </p>
        <p>
          Replies include accepting, declining or countering invitations and applications. We
          count one eligible request per opponent per UTC day with at least an hour’s notice.
          Unanswered requests count after the start time. Automatic declines and withdrawn
          requests without a reply are excluded.
        </p>
        <p>
          The median uses first replies to at least three different opponents. Messages don’t
          count.
        </p>
        <p>
          Once a booking’s scheduled end passes, only the team that canceled or left a lobby gets
          a cancellation. Bookings canceled by another team are excluded. An ended booking doesn’t
          verify attendance.
        </p>
      </details>
    </section>
  );
}
