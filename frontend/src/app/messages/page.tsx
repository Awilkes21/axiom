"use client";
import { Avatar } from "@/components/pictures";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Plus, Send } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { TeamSearch } from "@/components/team-search";
import { Title, Empty, Loading, Modal, Problem } from "@/components/ui";
import { useRequest, useAction } from "@/hooks/use-request";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import {
  createConversation,
  listConversationMessages,
  listConversations,
  sendConversationMessage,
  getTeamDetails,
} from "@/lib/api/endpoints";
import type { Conversation, Team } from "@/types/domain";
import { useClock } from "@/components/layout/local-clock";
import { day } from "@/lib/schedule";
import "./messages.css";

export default function Messages() {
  const { team } = useWorkspace();
  const to = Number(useSearchParams().get("to"));
  return team ? (
    <Inbox key={team.id + "-" + to} team={team} to={to} />
  ) : (
    <Empty href="/games" action="Create a team">
      Join a team to start a conversation.
    </Empty>
  );
}
function Inbox({ team, to }: { team: Team; to: number }) {
  const { time } = useClock();
  const { teams } = useWorkspace();
  const router = useRouter();
  const [id, select] = useState(0),
    [q, search] = useState(""),
    [create, open] = useState(false);
  const [drafts, edit] = useState<Record<number, string>>({});
  const threads = useRequest("threads", listConversations);
  const { busy, run, error } = useAction();
  const list =
    threads.data?.conversations.filter((c) => [c.team1.id, c.team2.id].includes(team.id)) ?? [];
  function other(c: Conversation) {
    return c.team1.id === team.id ? c.team2 : c.team1;
  }
  const target = list.find((c) => other(c).id === to);
  const [following, follow] = useState(!!to);
  const needsThread = following && !!to && !target && !threads.loading && to !== team.id;
  const recipient = useRequest(needsThread ? String(to) : null, () => getTeamDetails(to));
  const active =
    list.find((c) => c.id === id) ??
    (following ? target : undefined) ??
    (id ? undefined : list[0]);
  const visible = list.filter((c) =>
    other(c).name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  useEffect(() => {
    if (!id && active) select(active.id);
  }, [id, active]);
  useRealtimeEvents((e) => {
    if (e.type === "message:created") threads.refresh();
  });
  function close() {
    open(false);
    follow(false);
    if (to) router.replace("/messages?teamId=" + team.id);
  }
  function start(recipientId: number) {
    void run(
      () => createConversation(team.id, recipientId),
      ({ conversationId }) => {
        search("");
        open(false);
        follow(false);
        select(conversationId);
        threads.refresh();
      },
    );
  }
  const [mobileList, back] = useState(!to);
  return (
    <>
      <Title title="Messages" hint={team.name}>
        <button className="primary" onClick={() => open(true)}>
          <Plus />
          New conversation
        </button>
      </Title>
      <Problem text={threads.error} retry={threads.refresh} />
      {threads.loading ? (
        <Loading />
      ) : !list.length ? (
        <Empty>No conversations for {team.name} yet.</Empty>
      ) : (
        <div className="inbox" data-list={mobileList}>
          <aside>
            <div className="thread-filter">
              <input
                aria-label="Filter conversations"
                placeholder="Filter conversations"
                type="search"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            {visible.map((c) => (
              <button
                key={c.id}
                className="thread"
                aria-pressed={active?.id === c.id}
                onClick={() => {
                  select(c.id);
                  back(false);
                  follow(false);
                }}
              >
                <Avatar kind="team" id={other(c).id} name={other(c).name} />
                <span className="grow">
                  <b>{other(c).name}</b>
                  <small>{c.latestMessage?.body ?? "No messages yet"}</small>
                </span>
                {c.latestMessage && <small>{time(c.latestMessage.createdAt)}</small>}
              </button>
            ))}
            {!visible.length && <Empty>No matching teams.</Empty>}
          </aside>
          {!active ? (
            <Loading label="Opening conversation…" />
          ) : (
            <Thread
              key={active.id}
              team={team}
              id={active.id}
              other={other(active)}
              draft={drafts[active.id] ?? ""}
              setDraft={(text) => edit((prev) => ({ ...prev, [active.id]: text }))}
              refresh={threads.refresh}
              back={() => back(true)}
            />
          )}
        </div>
      )}
      {(create || needsThread) && (
        <Modal title="New conversation" close={close}>
          <div className="stack">
            <p>
              Sending as <b>{team.name}</b>
            </p>
            {needsThread ? (
              <button
                disabled={busy || recipient.loading}
                className="primary"
                onClick={() => {
                  back(false);
                  start(to);
                }}
              >
                Message {recipient.data?.team.name ?? "opposing team"}
              </button>
            ) : (
              <TeamSearch
                label="Recipient team"
                exclude={teams.map((t) => t.id)}
                select={(t) => {
                  back(false);
                  start(t.id);
                }}
              />
            )}
            <Problem text={error} />
          </div>
        </Modal>
      )}
    </>
  );
}
function Thread({
  team,
  id,
  other,
  draft,
  setDraft,
  refresh,
  back,
}: {
  team: Team;
  id: number;
  other: Team;
  draft: string;
  setDraft: (text: string) => void;
  refresh: () => void;
  back: () => void;
}) {
  const { time } = useClock();
  const feed = useRequest(String(id), () => listConversationMessages(id));
  const { busy, run, error } = useAction();
  const log = useRef<HTMLDivElement>(null);
  useRealtimeEvents((e) => {
    if (e.type === "message:created" && e.conversationId === id) feed.refresh();
  });
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [feed.data]);
  function send() {
    if (!draft.trim() || busy) return;
    void run(
      () => sendConversationMessage(id, team.id, draft.trim()),
      () => {
        setDraft("");
        feed.refresh();
        refresh();
      },
    );
  }
  return (
    <section className="thread-body">
      <header className="inline">
        <button className="icon thread-back" onClick={back} aria-label="Conversations">
          <ArrowLeft />
        </button>
        <h2 className="grow">{other.name}</h2>
        {other.visibility === "public" && (
          <Link className="link" href={"/teams/" + other.id}>
            View team
          </Link>
        )}
      </header>
      <div className="log" ref={log} role="log">
        {feed.loading ? (
          <Loading />
        ) : !feed.data?.messages.length ? (
          <Empty>Start the conversation with {other.name}.</Empty>
        ) : (
          feed.data.messages.map((m) => (
            <article data-mine={team.id === m.senderTeamId} key={m.id}>
              <div className="inline">
                {m.senderAccountId && (
                  <Avatar
                    kind="player"
                    id={m.senderAccountId}
                    name={m.senderDisplayName ?? ""}
                    size={24}
                    fallback={null}
                  />
                )}
                <b>{m.senderDisplayName || m.senderTeamName || "Axiom"}</b>
                <small>
                  {m.senderTeamName} · {day(m.createdAt)} · {time(m.createdAt)}
                </small>
              </div>
              {m.messageType !== "message" && (
                <div className="overline accent">{m.messageType.replace("_", " ")}</div>
              )}
              <p>{m.body}</p>
              {m.messageType === "scrim_request" && (
                <Link
                  className="link"
                  href={
                    "/scrims/marketplace?teamId=" +
                    team.id +
                    "&view=" +
                    (team.id === m.senderTeamId ? "sent" : "activity")
                  }
                >
                  View requests
                </Link>
              )}
            </article>
          ))
        )}
      </div>
      <div className="compose">
        <Problem text={feed.error || error} retry={feed.error ? feed.refresh : undefined} />
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            className="grow"
            rows={2}
            aria-label="Message"
            placeholder={"Message as " + team.name}
            value={draft}
            maxLength={2000}
            readOnly={busy}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button className="primary" disabled={busy || !draft.trim()} aria-label="Send message">
            <Send />
            Send
          </button>
        </form>
      </div>
    </section>
  );
}
