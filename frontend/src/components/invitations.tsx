"use client";
import { useWorkspace } from "@/components/layout/page-shell";
import { Problem, Loading } from "@/components/ui";
import { listMyTeamInvitations, respondToTeamInvitation } from "@/lib/api/endpoints";
import { useRequest, useAction } from "@/hooks/use-request";
export function Invitations({ showEmpty = false }: { showEmpty?: boolean }) {
  const { refresh, notify } = useWorkspace();
  const list = useRequest("invites", listMyTeamInvitations);
  const { busy, run, error } = useAction();
  if (list.loading) return <Loading label="Checking invitations…" />;
  if (list.error) return <Problem text={list.error} retry={list.refresh} />;
  if (!list.data?.invitations.length)
    return showEmpty ? <p className="muted">No pending team invitations.</p> : null;
  return (
    <section className="stack">
      <h3>Team invitations</h3>
      {list.data.invitations.map((i) => (
        <div key={i.id} className="stack rule">
          <p>
            <b>{i.teamName}</b> · {i.role}
          </p>
          <div className="actions">
            {(["accepted", "declined"] as const).map((d) => (
              <button
                key={d}
                className={d === "accepted" ? "primary" : "secondary"}
                disabled={busy}
                onClick={() =>
                  run(
                    () => respondToTeamInvitation(i.id, d),
                    () => {
                      list.refresh();
                      refresh();
                      notify(
                        d === "accepted" ? "Joined " + i.teamName + "." : "Invitation declined.",
                      );
                    },
                  )
                }
              >
                {d === "accepted" ? "Join team" : "Decline"}
              </button>
            ))}
          </div>
        </div>
      ))}
      <Problem text={error} />
    </section>
  );
}
