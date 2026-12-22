"use client";
import { useState } from "react";
import Link from "next/link";
import { Star, Pencil } from "lucide-react";
import { ReliabilityStats } from "./reliability";
import { opponentRating } from "@/lib/reliability";
import { useWorkspace } from "@/components/layout/page-shell";
import { useClock } from "@/components/layout/local-clock";
import { Modal, Problem, Loading } from "@/components/ui";
import { useAction, useRequest } from "@/hooks/use-request";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { day } from "@/lib/schedule";
import { getCompetition, saveCompetition, savePartner } from "@/lib/api/discovery";
import type { Club, Partner, Profile } from "@/lib/discovery";
import type { Team } from "@/types/domain";
import "./competition.css";

export function Favorite({
  team,
  other,
  refresh,
}: {
  team: Team;
  other: Partner;
  refresh: () => void;
}) {
  const { notify } = useWorkspace();
  const { busy, error, run } = useAction();
  const label = other.favorite ? "Remove from favorites" : "Add to favorites";
  return (
    <>
      <button
        type="button"
        title={label}
        aria-label={label + " · " + other.name}
        className="icon favorite"
        aria-pressed={other.favorite}
        disabled={busy}
        onClick={() =>
          void run(
            () => savePartner(team.id, other.id, !other.favorite),
            ({ favorite }) => {
              refresh();
              notify(
                other.name + (favorite ? " saved to favorites." : " removed from favorites."),
              );
            },
          )
        }
      >
        <Star fill={other.favorite ? "currentColor" : "none"} />
      </button>
      <Problem text={error} />
    </>
  );
}

export function TeamRating({
  reviews,
  compact = false,
}: Pick<Club, "reviews"> & { compact?: boolean }) {
  const rating = opponentRating(reviews);
  if (!reviews || rating === null)
    return compact ? null : <small>No rating yet · Requires three independent reviews</small>;
  const score = <strong className="rating-score">{rating}/5</strong>;
  const count = reviews.total + " reviews";
  if (compact)
    return (
      <small className="rating-line">
        {score} · {count}
      </small>
    );
  return (
    <details className="review-summary">
      <summary>
        Opponent rating {score} <small>· {count}</small>
      </summary>
      <dl>
        <div>
          <dt>Would scrim again</dt>
          <dd>
            {reviews.recommend}/{reviews.total}
          </dd>
        </div>
        <div>
          <dt>Ready on time</dt>
          <dd>
            {reviews.punctual}/{reviews.total}
          </dd>
        </div>
        <div>
          <dt>Clear communication</dt>
          <dd>
            {reviews.communication}/{reviews.total}
          </dd>
        </div>
      </dl>
      <small>
        Each answer counts equally. Only the latest review per opponent counts, with one vote per
        reviewer.
      </small>
    </details>
  );
}

export function ProfileFacts({ club }: { club: Club }) {
  const { games } = useWorkspace();
  const extra = games
    .find((g) => g.id === club.titleId)
    ?.formats.filter((f) => f.id !== club.format.id && club.formats?.includes(f.id!));
  const facts = [
    ["Level", [club.level, club.league].filter(Boolean).join(" · ")],
    ["Region", [club.region, club.servers?.join(", ")].filter(Boolean).join(" · ")],
    ["Languages", club.languages?.join(", ")],
    ["Formats", [club.format.name, ...(extra ?? []).map((f) => f.name)].join(", ")],
    ["Focus", club.objectives],
    ["Preferences", club.preferences],
  ];
  return (
    <dl className="profile-facts">
      {facts.map(
        ([label, value]) =>
          value && (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

export function Competition({ team, manager }: { team: Team; manager: boolean }) {
  const profile = useRequest(
    [
      "competition",
      team.id,
      team.titleId,
      team.format.id,
      team.format.lineupSize,
      team.visibility,
    ].join("-"),
    () => getCompetition(team.id),
  );
  const { time } = useClock();
  const [open, edit] = useState(false);
  const { notify } = useWorkspace();
  if (!profile.data)
    return profile.loading ? (
      <Loading />
    ) : (
      <Problem text={profile.error} retry={profile.refresh} />
    );
  const { team: club, history } = profile.data;
  return (
    <section className="competition">
      <div className="between">
        <h2>Competitive profile</h2>
        {manager && (
          <button className="link" onClick={() => edit(true)}>
            <Pencil /> Edit profile
          </button>
        )}
      </div>
      <TeamRating reviews={club.reviews} />
      <ProfileFacts club={club} />
      <ReliabilityStats data={club.reliability} />
      {manager && !club.region && !club.level && (
        <p className="muted">
          Set your region, level and servers to improve scrim recommendations.
        </p>
      )}
      {club.shareHistory && team.visibility === "public" && (
        <details>
          <summary>Public scrim history · {history.length}</summary>
          {!history.length && <small>No past bookings shared by both sides yet.</small>}
          {history.map((m) => (
            <div className="row" key={m.id}>
              <small>
                {day(m.scheduledAt)} · {time(m.scheduledAt)}
              </small>
              <b className="grow">{m.opponents.join(", ")}</b>
              <small>{m.format.name}</small>
            </div>
          ))}
        </details>
      )}
      {manager && (
        <div className="inline">
          <Link className="link" href={"/scrims/marketplace?view=teams&teamId=" + team.id}>
            Find practice partners →
          </Link>
          <Link className="link" href={"/scrims/marketplace?view=history&teamId=" + team.id}>
            Past scrims & feedback →
          </Link>
        </div>
      )}
      {open && (
        <EditProfile
          club={club}
          close={() => edit(false)}
          done={() => {
            edit(false);
            profile.refresh();
            notify("Competitive profile saved.");
          }}
        />
      )}
    </section>
  );
}

function EditProfile({ club, close, done }: { club: Club; close: () => void; done: () => void }) {
  const { games } = useWorkspace();
  const formats = games.find((g) => g.id === club.titleId)?.formats ?? [];
  const initial = {
    region: club.region ?? "",
    languages: club.languages?.join(", ") ?? "",
    servers: club.servers?.join(", ") ?? "",
    level: club.level ?? "",
    league: club.league ?? "",
    objectives: club.objectives ?? "",
    preferences: club.preferences ?? "",
    formats: club.formats ?? [],
    shareWindows: !!club.shareWindows,
    shareHistory: !!club.shareHistory,
  };
  const [v, set] = useState(initial);
  const { busy, error, run } = useAction();
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  useUnsavedChanges(dirty && !busy);
  function tags(s: string) {
    return s
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
  }
  const fields = [
    ["region", "Region", "North America"],
    ["league", "League", "League or division"],
    ["servers", "Preferred servers", "Illinois, Virginia"],
    ["languages", "Languages", "English, Spanish"],
  ] as const;
  return (
    <Modal
      title="Competitive profile"
      close={() => {
        if (!busy && (!dirty || confirm("Discard profile changes?"))) close();
      }}
      wide
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const payload: Profile = {
            ...v,
            languages: tags(v.languages),
            servers: tags(v.servers),
          };
          void run(() => saveCompetition(club.id, payload), done);
        }}
      >
        <div className="pair">
          <label>
            Competitive level
            <select value={v.level} onChange={(e) => set({ ...v, level: e.target.value })}>
              <option value="">Unspecified</option>
              {club.levels.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          {fields.map(([field, label, placeholder]) => (
            <label key={field}>
              {label}
              <input
                value={v[field]}
                placeholder={placeholder}
                maxLength={field === "region" ? 60 : field === "league" ? 100 : 500}
                onChange={(e) => set({ ...v, [field]: e.target.value })}
              />
            </label>
          ))}
          <div className="stack">
            <b>Supported formats</b>
            <div className="actions">
              {!formats.length
                ? club.format.name
                : formats.map((f) => (
                    <label className="check" key={f.id}>
                      <input
                        type="checkbox"
                        checked={club.format.id === f.id || v.formats.includes(f.id!)}
                        disabled={club.format.id === f.id}
                        onChange={(e) =>
                          set({
                            ...v,
                            formats: e.target.checked
                              ? [...v.formats, f.id!]
                              : v.formats.filter((id) => id !== f.id),
                          })
                        }
                      />
                      {f.name} · {f.lineupSize} per team
                    </label>
                  ))}
            </div>
          </div>
          <label>
            Practice objectives
            <textarea
              maxLength={300}
              placeholder="What are you working on?"
              value={v.objectives}
              onChange={(e) => set({ ...v, objectives: e.target.value })}
            />
          </label>
          <label>
            Practice preferences
            <textarea
              maxLength={300}
              placeholder="Block structure, rules, voice or server setup"
              value={v.preferences}
              onChange={(e) => set({ ...v, preferences: e.target.value })}
            />
          </label>
        </div>
        <div className="rule stack">
          <b>Discovery and privacy</b>
          <label className="check">
            <input
              type="checkbox"
              checked={v.shareWindows}
              onChange={(e) => set({ ...v, shareWindows: e.target.checked })}
            />
            Share full-lineup availability for matching. Individual replies stay private.
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={v.shareHistory}
              onChange={(e) => set({ ...v, shareHistory: e.target.checked })}
            />
            Show recent scrims when all participating teams also share history.
          </label>
          {club.visibility === "private" && (
            <small>
              Only members see this profile while the team is private. Sharing takes effect if the
              team becomes public.
            </small>
          )}
        </div>
        <Problem text={error} />
        <div className="between">
          <small>{club.name} · Use commas between servers or languages.</small>
          <button className="primary" disabled={busy || !dirty}>
            {busy ? "Saving…" : "Save profile"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
