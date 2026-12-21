"use client";
import { WithdrawApplication } from "@/components/withdraw-application";
import { useState } from "react";
import { useWorkspace } from "@/components/layout/page-shell";
import { useAction } from "@/hooks/use-request";
import { Problem, Status } from "@/components/ui";
import { applyToScrimPost } from "@/lib/api/endpoints";
import type { ScrimApplication, ScrimPost, Team } from "@/types/domain";
export function Apply({
  blocked,
  post,
  team,
  current,
  refresh,
}: {
  post: ScrimPost;
  team: Team;
  blocked: boolean;
  current?: ScrimApplication;
  refresh: () => void;
}) {
  const [message, edit] = useState("");
  const { notify } = useWorkspace();
  const { busy, run, error } = useAction();
  if (current && ["pending", "accepted"].includes(current.status))
    return (
      <div className="between">
        <Status value={current.status} label={"Request " + current.status} />
        {current.status === "pending" && (
          <WithdrawApplication id={current.id} teamId={team.id} refresh={refresh} />
        )}
      </div>
    );
  return (
    <form
      className="stack rule"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          () => applyToScrimPost(post.id, team.id, message.trim()),
          () => {
            notify("Request sent.");
            refresh();
          },
        );
      }}
    >
      <label>
        Message to host (optional)
        <textarea
          maxLength={500}
          placeholder="Map or server preferences…"
          value={message}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <Problem text={error} />
      <button className="primary" disabled={busy || blocked}>
        {busy ? "Sending…" : "Apply as " + team.name}
      </button>
    </form>
  );
}
