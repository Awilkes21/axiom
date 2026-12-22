"use client";
import { useState } from "react";
import Link from "next/link";
import { useWorkspace } from "@/components/layout/page-shell";
import { Modal, Problem } from "@/components/ui";
import { useAction, useRequest } from "@/hooks/use-request";
import { apiFetch } from "@/lib/api/client";
import { createTeamInvitation } from "@/lib/api/endpoints";
import {
  apply,
  removeListing,
  saveListing,
  decide,
  type Listing,
  type Application,
} from "@/lib/api/recruitment";
import type { Team } from "@/types/domain";

type DialogProps = { close: () => void; done: (message: string, removed?: boolean) => void };
export function Editor({
  team,
  initial,
  profiles = [],
  titleId,
  close,
  done,
}: DialogProps & { team?: Team; initial?: Listing; profiles?: Listing[]; titleId?: number }) {
  const { games, user } = useWorkspace();
  const [game, choose] = useState(
    team?.titleId || initial?.titleId || titleId || profiles[0]?.titleId || games[0]?.id,
  );
  const current = team
    ? initial
    : (profiles.find((p) => p.titleId === game) ??
      (initial?.titleId === game ? initial : undefined));
  const title = games.find((g) => g.id === game);
  const suggestions = useRequest(title?.slug ?? null, () =>
    apiFetch<{ roles: string[] }>("/games/" + title?.slug + "/roles"),
  );
  const { run, error, busy } = useAction();
  const [dirty, change] = useState(false);
  function discard() {
    return !busy && (!dirty || confirm("Discard unsaved changes?"));
  }
  const heading = team ? (current ? "Edit opening" : "Post opening") : "Player profile";
  return (
    <Modal
      title={heading}
      close={() => {
        if (discard()) close();
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void run(
            () => saveListing(form, team?.id ?? null, game, !!team || form.has("looking")),
            () => done(team ? "Opening published." : "Player profile published."),
          );
        }}
      >
        {team ? (
          <p>
            <b>{team.name}</b> · {title?.name}
          </p>
        ) : (
          <label>
            Game
            <select
              value={game}
              disabled={busy}
              onChange={(e) => {
                if (discard()) {
                  choose(+e.target.value);
                  change(false);
                }
              }}
            >
              {games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                  {profiles.some((p) => p.titleId === g.id) ? " · Published" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <div key={game} className="stack" onChange={() => change(true)}>
          {team ? (
            <small>Anyone signed in can see this opening and apply.</small>
          ) : (
            <div className="listing-visibility">
              <label className="check">
                <input type="checkbox" name="looking" defaultChecked={current?.looking ?? true} />
                List me in Find players
              </label>
              <small>
                Anyone signed in can view your published profile, name and picture, even when
                you’re off the list.
              </small>
            </div>
          )}
          <label>
            {team ? "Roles needed" : "Preferred roles"}
            <input
              name="roles"
              required
              maxLength={100}
              defaultValue={current?.roles}
              placeholder="Position or specialty"
              list="positions"
            />
            <datalist id="positions">
              {suggestions.data?.roles.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </label>
          <div className="pair">
            <label>
              Region
              <input
                required
                name="region"
                maxLength={60}
                defaultValue={current?.region}
                placeholder="e.g. NA East"
              />
            </label>
            <label>
              Level or rank
              <input
                name="level"
                maxLength={60}
                defaultValue={current?.level}
                placeholder="Optional"
              />
            </label>
          </div>
          <label>
            Practice schedule
            <input
              name="schedule"
              defaultValue={current?.schedule}
              maxLength={120}
              placeholder="Days, times and time zone"
            />
          </label>
          <label>
            {team ? "Expectations and tryouts" : "Competitive experience"}
            <textarea
              name="description"
              required
              maxLength={800}
              rows={4}
              defaultValue={current?.description}
              placeholder={
                team
                  ? "What should a player know before applying?"
                  : "Teams, results and what you want to work on"
              }
            />
          </label>
        </div>
        <Problem text={error} />
        <div className="between listing-actions">
          {current ? (
            <button
              type="button"
              disabled={busy}
              className="subtle"
              onClick={() => {
                if (
                  confirm(
                    team
                      ? "Close this opening and end all pending applications?"
                      : "Remove this game profile from public view?",
                  )
                )
                  void run(
                    () => removeListing(current.id),
                    () => done(team ? "Opening closed." : "Player profile removed.", true),
                  );
              }}
            >
              {team ? "Close opening" : "Remove profile"}
            </button>
          ) : (
            <span />
          )}
          <button className="primary" disabled={busy || !game}>
            {busy
              ? "Saving…"
              : current
                ? "Save changes"
                : team
                  ? "Publish opening"
                  : "Publish profile"}
          </button>
        </div>
        {!team && current && (
          <Link
            className="link"
            href={"/players/" + user?.id}
            onClick={(e) => {
              if (!discard()) e.preventDefault();
            }}
          >
            View public profile
          </Link>
        )}
      </form>
    </Modal>
  );
}

export function Apply({ listing, close, done }: DialogProps & { listing: Listing }) {
  const { run, busy, error } = useAction();
  const [note, write] = useState("");
  return (
    <Modal
      title={"Apply to " + listing.name}
      close={() => {
        if (!busy && (!note || confirm("Discard application?"))) close();
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            () => apply(listing.id, note),
            () => done("Application sent to " + listing.name + "."),
          );
        }}
      >
        <p>
          {listing.roles} · {listing.region}
        </p>
        <label>
          Message to the team
          <textarea
            required
            maxLength={600}
            rows={5}
            value={note}
            onChange={(e) => write(e.target.value)}
            placeholder="Your experience, availability and preferred role"
          />
        </label>
        <small>
          Only you and the team’s admins and managers can read this message. They’ll see your
          display name and any published player profiles.
        </small>
        <Problem text={error} />
        <button className="primary" disabled={busy || !note.trim()}>
          {busy ? "Sending…" : "Send application"}
        </button>
      </form>
    </Modal>
  );
}

export function Invite({
  player,
  teams,
  request,
  close,
  done,
}: DialogProps & {
  player: { name: string; accountId: number };
  teams: Team[];
  request?: Application;
}) {
  const { run, busy, error } = useAction();
  const [team, choose] = useState(request?.teamId ?? teams[0]?.id);
  const [role, setRole] = useState<"player" | "sub" | "coach">("player");
  return (
    <Modal
      title={"Invite " + player.name}
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const sent = () => done("Team invitation sent.");
          if (request) void run(() => decide(request.id, "invite", role), sent);
          else void run(() => createTeamInvitation(team, player.accountId, role), sent);
        }}
      >
        {request ? (
          <b>{request.teamName}</b>
        ) : (
          <label>
            Team
            <select value={team} onChange={(e) => choose(+e.target.value)}>
              {teams.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Roster role
          <select value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
            <option value="player">Player</option>
            <option value="sub">Substitute</option>
            <option value="coach">Coach</option>
          </select>
        </label>
        <small>The player must accept before joining the roster.</small>
        <Problem text={error} />
        <button className="primary" disabled={busy || !team}>
          {busy ? "Sending…" : "Send invitation"}
        </button>
      </form>
    </Modal>
  );
}
