"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import { WithdrawApplication } from "./withdraw-application";
import { timeLeft } from "@/lib/discovery";
import { useClock } from "@/components/layout/local-clock";
import { useWorkspace } from "@/components/layout/page-shell";
import { useAction } from "@/hooks/use-request";
import { Empty, Problem } from "@/components/ui";
import { ManagePractice } from "@/components/calendar/series-editor";
import { OfferButton } from "@/components/negotiation";
import { decideScrimApplication, respondToScrimInvite } from "@/lib/api/endpoints";
import { answerOffer } from "@/lib/api/discovery";
import { day, incoming, zone } from "@/lib/schedule";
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
  applicationId?: number;
  postId?: number;
  expiresAt: string;
  note?: string;
  blocked?: boolean;
  offer?: Offer;
  series?: boolean;
};
export function useActivityClock(data: Activity | undefined) {
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const wake = () => tick(Date.now());
    const expires =
      data?.offers.reduce((next, o) => {
        const end = Date.parse(o.expiresAt);
        return end > now ? Math.min(end, next) : next;
      }, Infinity) ?? Infinity;
    const timer = setTimeout(wake, Math.max(10, Math.min(30000, expires - Date.now())));
    window.addEventListener("focus", wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", wake);
    };
  }, [data, now]);
  return now;
}

export function collectActivity(
  id: number,
  data: Activity | undefined,
  matches: CalendarScrim[],
  now: number,
) {
  const items: Item[] = [];
  const active =
    data?.offers.filter((o) => o.status === "pending" && Date.parse(o.expiresAt) > now) ?? [];
  const pending = active.flatMap((o) => o.changes);
  for (const offer of active) {
    const others = offer.teams.filter((t) => t.id !== id);
    items.push({
      queue: offer.approvals.includes(id) ? "Sent" : "Needs reply",
      opponent: others.map((t) => t.name).join(", "),
      opponentId: others.length === 1 ? others[0].id : undefined,
      type: "offers",
      terms: offer.changes[0],
      id: offer.id,
      expiresAt: offer.expiresAt,
      applicationId: data?.requests.find(
        (a) => a.requestingTeamId === id && a.id === offer.changes[0].applicationId,
      )?.id,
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
    if (
      a.status !== "pending" ||
      Date.parse(a.start) <= now ||
      pending.some((c) => c.applicationId === a.id)
    )
      continue;
    const host = a.hostTeamId === id;
    items.push({
      queue: host ? "Needs reply" : "Sent",
      opponent: a.opponent,
      opponentId: host ? a.requestingTeamId : a.hostTeamId,
      terms: a,
      type: "applications",
      id: a.id,
      applicationId: host ? undefined : a.id,
      postId: a.postId,
      expiresAt: a.start,
      note: a.message ?? undefined,
      blocked: a.busy,
    });
  }
  for (const m of matches) {
    if (
      m.postId ||
      m.status !== "pending" ||
      Date.parse(m.scheduledAt) <= now ||
      pending.some((c) => c.scrimId === m.id)
    )
      continue;
    const end = scrimEnd(m);
    items.push({
      queue: incoming(m, id) ? "Needs reply" : "Sent",
      opponent: m.opponent.name,
      opponentId: m.opponent.id,
      terms: { start: m.scheduledAt, end, format: m.format },
      type: "scrims",
      id: m.id,
      expiresAt: m.scheduledAt,
      blocked:
        m.opponentBusy || conflict(matches, m.scheduledAt, end, m.id)?.status === "confirmed",
      series: !!m.seriesId,
    });
  }
  return items.sort(
    (a, b) => Number(!!b.offer) - Number(!!a.offer) || a.expiresAt.localeCompare(b.expiresAt),
  );
}

type Props = {
  team: Team;
  now: number;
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
          : "No outstanding requests."}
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

function ActivityRow({ team, refresh, item, lineupAt, now }: Props & { item: Item }) {
  const { timeRange, time } = useClock();
  const { notify } = useWorkspace();
  const { run, error, busy } = useAction();
  const { id, opponent, opponentId, terms, offer, type, note, queue, blocked } = item;
  const incoming = queue === "Needs reply";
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
          <time
            dateTime={item.expiresAt}
            className={Date.parse(item.expiresAt) - now < 3600000 ? "warn" : "muted"}
          >
            {timeLeft(item.expiresAt, now)}
          </time>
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
                <b className="accent">{block(c)}</b>
              </div>
            ))}
            <small>
              Proposed by {sender?.name} · {offer.approvals.length}/{offer.teams.length} approved
              {" · Awaiting " +
                offer.teams
                  .filter((t) => !offer.approvals.includes(t.id))
                  .map((t) => t.name)
                  .join(", ")}
            </small>
            <small>
              Offer expires {day(offer.expiresAt)} · {time(offer.expiresAt)}{" "}
              {zone(offer.expiresAt)}
            </small>
          </>
        ) : (
          <div>{block(terms)}</div>
        )}
        {(!offer || offer.changes.length === 1) && (
          <CoverageHint value={lineupAt(terms.start, terms.end, terms.format.lineupSize)} />
        )}
        {note && <p className="note-body">{note}</p>}
        {blocked && <p className="warn">A team is already booked at this time.</p>}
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
        {(!offer || (incoming && offer.changes.length === 1)) &&
          (incoming || type === "applications") && (
            <OfferButton
              team={team}
              opponent={opponent}
              terms={terms}
              previousId={offer?.id}
              originalStart={source?.from}
              postId={source?.postId ?? item.postId}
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
        {offer?.proposer === team.id && (
          <button className="secondary" disabled={busy} onClick={() => decide("withdraw")}>
            Withdraw offer
          </button>
        )}
        {!incoming && type === "scrims" && (
          <ManagePractice id={id} kind="scrims" series={!!item.series} refresh={refresh} />
        )}
        {item.applicationId && (
          <WithdrawApplication teamId={team.id} id={item.applicationId} refresh={refresh} />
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
