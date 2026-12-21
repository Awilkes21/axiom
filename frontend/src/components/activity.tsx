"use client";
import Link from "next/link";
import { useClock } from "@/components/layout/local-clock";
import { useWorkspace } from "@/components/layout/page-shell";
import { useAction } from "@/hooks/use-request";
import { Empty, Problem, Status } from "@/components/ui";
import { ManagePractice } from "@/components/calendar/series-editor";
import { OfferButton } from "@/components/negotiation";
import { decideScrimApplication, respondToScrimInvite } from "@/lib/api/endpoints";
import { answerOffer } from "@/lib/api/discovery";
import { day, incoming } from "@/lib/schedule";
import {
  conflict,
  endTime,
  formatLabel,
  scrimEnd,
  type Coverage,
  lineupLabel,
} from "@/lib/practice";
import type { Activity, Offer, Terms } from "@/lib/discovery";
import type { CalendarScrim, Team } from "@/types/domain";

export type Queue = "Needs reply" | "Sent" | "History";
type Item = {
  queue: Queue;
  opponent: string;
  opponentId?: number;
  terms: Terms;
  type: "applications" | "scrims" | "offers";
  id: number;
  status: string;
  note?: string;
  blocked?: boolean;
  offer?: Offer;
  series?: boolean;
};
export function collectActivity(
  id: number,
  data: Activity | undefined,
  matches: CalendarScrim[],
) {
  const items: Item[] = [];
  const pending =
    data?.offers.filter((o) => o.status === "pending").flatMap((o) => o.changes) ?? [];
  for (const offer of data?.offers ?? []) {
    const others = offer.teams.filter((t) => t.id !== id);
    items.push({
      queue:
        offer.status !== "pending"
          ? "History"
          : offer.approvals.includes(id)
            ? "Sent"
            : "Needs reply",
      opponent: others.map((t) => t.name).join(", "),
      opponentId: others.length === 1 ? others[0].id : undefined,
      type: "offers",
      terms: offer.changes[0],
      id: offer.id,
      status: offer.status,
      note: offer.note,
      blocked: offer.changes.some(
        (c) =>
          c.participants.includes(id) &&
          conflict(matches, c.start, c.end, c.scrimId)?.status === "confirmed",
      ),
      offer,
    });
  }
  for (const a of data?.requests ?? []) {
    if (pending.some((c) => c.applicationId === a.id)) continue;
    const host = a.hostTeamId === id;
    items.push({
      queue: a.status !== "pending" ? "History" : host ? "Needs reply" : "Sent",
      opponent: a.opponent,
      opponentId: host ? a.requestingTeamId : a.hostTeamId,
      terms: a,
      type: "applications",
      id: a.id,
      status: a.status,
      note: a.message ?? undefined,
      blocked: a.busy,
    });
  }
  for (const m of matches) {
    if (m.postId || pending.some((c) => c.scrimId === m.id)) continue;
    if (
      m.status === "confirmed" &&
      data?.offers.some(
        (o) => o.status === "accepted" && o.changes.some((c) => c.scrimId === m.id),
      )
    )
      continue;
    const end = scrimEnd(m);
    items.push({
      queue:
        m.status !== "pending" || Date.parse(m.scheduledAt) <= Date.now()
          ? "History"
          : incoming(m, id)
            ? "Needs reply"
            : "Sent",
      opponent: m.opponent.name,
      opponentId: m.opponent.id,
      terms: { start: m.scheduledAt, end, format: m.format },
      type: "scrims",
      id: m.id,
      status:
        m.status === "pending" && Date.parse(m.scheduledAt) <= Date.now() ? "expired" : m.status,
      blocked:
        m.opponentBusy || conflict(matches, m.scheduledAt, end, m.id)?.status === "confirmed",
      series: !!m.seriesId,
    });
  }
  return items.sort(
    (a, b) => Number(!!b.offer) - Number(!!a.offer) || a.terms.start.localeCompare(b.terms.start),
  );
}

type Props = {
  team: Team;
  refresh: () => void;
  lineupAt: (start: string, end: string, size: number) => Coverage | undefined;
};
export function ActivityList({
  items,
  queue,
  ...props
}: Props & { items: Item[]; queue: Queue }) {
  const filtered = items.filter((i) => i.queue === queue);
  if (!filtered.length)
    return (
      <Empty>
        {queue === "Needs reply"
          ? "You're caught up. No requests need a reply."
          : queue === "Sent"
            ? "No outstanding requests."
            : "No resolved requests or offers."}
      </Empty>
    );
  return (
    <div className="activity-list">
      {filtered.map((item) => (
        <ActivityRow key={item.type + item.id} {...props} item={item} />
      ))}
    </div>
  );
}

function ActivityRow({ team, refresh, item, lineupAt }: Props & { item: Item }) {
  const { timeRange } = useClock();
  const { notify } = useWorkspace();
  const { run, error, busy } = useAction();
  const { id, opponent, opponentId, terms, offer, status, type, note, queue, blocked } = item;
  const incoming = queue === "Needs reply",
    closed = queue === "History";
  const label = offer
    ? offer.changes.length > 1
      ? "Series change"
      : "Proposed terms"
    : type === "applications"
      ? "Application"
      : "Direct invite";
  const source = offer?.changes[0];
  const sender = offer?.teams.find((t) => t.id === offer.proposer);
  const block = (t: Terms) =>
    day(t.start) + " · " + timeRange(t.start, t.end, true) + " · " + formatLabel(t.format);
  function reply(accept: boolean) {
    if (
      !confirm(
        (accept ? "Accept the request" : "Decline the request") +
          " from " +
          opponent +
          "?" +
          (accept && type === "applications"
            ? " Filling the last place will decline other applicants."
            : ""),
      )
    )
      return;
    const decision = accept ? "accepted" : "rejected";
    const done = () => {
      refresh();
      notify(accept ? "Scrim confirmed." : "Request declined.");
    };
    if (type === "applications") void run(() => decideScrimApplication(id, decision), done);
    else void run(() => respondToScrimInvite(id, decision), done);
  }
  function decide(d: "accept" | "decline" | "withdraw") {
    if (
      !confirm(
        d === "accept"
          ? "Approve these terms? Once every team agrees, the schedule updates and applications for the old terms are cleared."
          : d === "withdraw"
            ? "Withdraw this offer?"
            : "Decline this offer and keep the original terms?",
      )
    )
      return;
    void run(
      () => answerOffer(id, team.id, d),
      (r) => {
        refresh();
        notify(
          r.status === "accepted"
            ? "Schedule updated."
            : r.status === "pending"
              ? "Approval recorded."
              : "Offer " + r.status + ".",
        );
      },
    );
  }
  return (
    <article className="activity-row">
      <div className="stack">
        <div className="inline">
          <span className="overline">{label}</span>
          {closed && <Status value={status} />}
        </div>
        <h2>{opponent}</h2>
        {offer ? (
          <>
            {offer.changes.map((c, i) => (
              <div key={i} className="terms">
                <small>
                  Original ·{" "}
                  {block({ start: c.from, end: endTime(c.from, c.duration), format: c.original })}
                </small>
                <b className={closed ? "" : "accent"}>{block(c)}</b>
              </div>
            ))}
            <small>
              Proposed by {sender?.name} · {offer.approvals.length}/{offer.teams.length} approved
              {!closed &&
                " · Awaiting " +
                  offer.teams
                    .filter((t) => !offer.approvals.includes(t.id))
                    .map((t) => t.name)
                    .join(", ")}
            </small>
          </>
        ) : (
          <div>{block(terms)}</div>
        )}
        {!closed && (!offer || offer.changes.length === 1) && (
          <CoverageHint value={lineupAt(terms.start, terms.end, terms.format.lineupSize)} />
        )}
        {note && <p className="note-body">{note}</p>}
        {!closed && blocked && <p className="warn">A team is already booked at this time.</p>}
        <Problem text={error} />
      </div>
      <div className="actions">
        {incoming && (
          <button
            className="primary"
            disabled={busy || blocked}
            onClick={() => (offer ? decide("accept") : reply(true))}
          >
            {offer ? "Approve" : "Accept"}
          </button>
        )}
        {!closed &&
          (!offer || (incoming && offer.changes.length === 1)) &&
          (incoming || type === "applications") && (
            <OfferButton
              team={team}
              opponent={opponent}
              terms={terms}
              previousId={offer?.id}
              id={source?.applicationId ?? source?.scrimId ?? id}
              kind={source?.applicationId || type === "applications" ? "applications" : "scrims"}
              refresh={refresh}
              label={incoming ? "Counteroffer" : "Propose change"}
            />
          )}
        {incoming && (
          <button
            className="subtle"
            disabled={busy}
            onClick={() => (offer ? decide("decline") : reply(false))}
          >
            Decline
          </button>
        )}
        {!closed && offer?.proposer === team.id && (
          <button className="secondary" disabled={busy} onClick={() => decide("withdraw")}>
            Withdraw offer
          </button>
        )}
        {!closed && !incoming && type === "scrims" && (
          <ManagePractice id={id} kind="scrims" series={!!item.series} refresh={refresh} />
        )}
        {opponentId && (
          <Link className="link" href={"/messages?teamId=" + team.id + "&to=" + opponentId}>
            Message
          </Link>
        )}
      </div>
    </article>
  );
}

function CoverageHint({ value }: { value: Coverage | undefined }) {
  if (!value) return null;
  return (
    <small className={value.ready ? "accent" : ""}>Your lineup · {lineupLabel(value)}</small>
  );
}
