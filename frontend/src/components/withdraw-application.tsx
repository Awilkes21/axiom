"use client";
import { useAction } from "@/hooks/use-request";
import { withdrawApplication } from "@/lib/api/discovery";
import { useWorkspace } from "@/components/layout/page-shell";
import { Problem } from "@/components/ui";

export function WithdrawApplication({
  teamId,
  id,
  refresh,
}: {
  teamId: number;
  id: number;
  refresh: () => void;
}) {
  const { notify } = useWorkspace();
  const { busy, run, error } = useAction();
  return (
    <>
      <button
        type="button"
        className="subtle"
        disabled={busy}
        onClick={() => {
          if (confirm("Withdraw this application? Any open counteroffer on it will also close."))
            void run(
              () => withdrawApplication(id, teamId),
              () => {
                refresh();
                notify("Application withdrawn.");
              },
            );
        }}
      >
        {busy ? "Withdrawing…" : "Withdraw application"}
      </button>
      <Problem text={error} />
    </>
  );
}
