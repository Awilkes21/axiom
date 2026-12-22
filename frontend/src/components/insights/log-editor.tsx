"use client";
import { useState } from "react";
import { Modal, Problem } from "@/components/ui";
import { useClock } from "@/components/layout/local-clock";
import { useAction } from "@/hooks/use-request";
import { day } from "@/lib/schedule";
import { outcomes, type PracticeLog } from "@/lib/insights";
import { writeLog } from "@/lib/api/insights";
import type { PracticeFormat } from "@/types/domain";
export function LogEditor({
  team,
  item,
  close,
  done,
}: {
  team: number;
  item: {
    id: number;
    opponent: string | null;
    start: string;
    end: string;
    format: PracticeFormat;
    log?: PracticeLog | null;
  };
  close: () => void;
  done: (message: string) => void;
}) {
  const { timeRange } = useClock();
  const { busy, run, error } = useAction();
  const log = item.log;
  const [outcome, set] = useState<keyof typeof outcomes | "">(log?.outcome ?? "");
  const [dirty, change] = useState(false);
  const played = outcome !== "" && outcome !== "notes" && outcome !== "missed";
  const scheduled = Math.round((Date.parse(item.end) - Date.parse(item.start)) / 60000);
  function dismiss() {
    if (!busy && (!dirty || confirm("Discard changes to this practice log?"))) close();
  }
  return (
    <Modal title={log ? "Edit practice log" : "Log practice"} close={dismiss}>
      <form
        className="stack"
        onChange={() => change(true)}
        onSubmit={(e) => {
          e.preventDefault();
          if (!outcome) return;
          const values = new FormData(e.currentTarget);
          const record = {
            outcome,
            score: played ? String(values.get("score") ?? "") : "",
            note: String(values.get("note") ?? ""),
            minutes: played && values.get("minutes") ? Number(values.get("minutes")) : null,
            placement: outcome === "placement" ? Number(values.get("placement")) : null,
          };
          void run(
            () => writeLog(team, item.id, record, log?.revision),
            () => done("Practice log saved."),
          );
        }}
      >
        <div>
          <h3>{item.opponent ?? "Practice"}</h3>
          <small>
            {day(item.start)} · {timeRange(item.start, item.end, true)} · {item.format.name}
          </small>
        </div>
        <small>
          Only your team’s coaches, managers and admins can see this log. Nothing is sent to
          opponents.
        </small>
        <label>
          Outcome
          <select
            required
            value={outcome}
            onChange={(e) => set(e.target.value as keyof typeof outcomes)}
          >
            <option value="" disabled>
              Choose what happened
            </option>
            {Object.entries(outcomes).map(([key, label]) => (
              <option key={key} value={key}>
                {key === "played" ? "Played without a result" : label}
              </option>
            ))}
          </select>
        </label>
        {played && (
          <div className="pair">
            <label>
              Minutes played
              <input
                type="number"
                name="minutes"
                min={1}
                max={1440}
                defaultValue={log?.minutes ?? ""}
                placeholder={"Scheduled " + scheduled + " min"}
              />
            </label>
            {outcome === "placement" && (
              <label>
                Place (1–{item.format.teamCount})
                <input
                  type="number"
                  name="placement"
                  required
                  min={1}
                  max={item.format.teamCount}
                  defaultValue={log?.placement ?? ""}
                />
              </label>
            )}
            {outcome !== "played" && (
              <label>
                Score or points
                <input
                  name="score"
                  maxLength={60}
                  placeholder="Optional"
                  defaultValue={log?.score ?? ""}
                />
              </label>
            )}
          </div>
        )}
        <label>
          Coaching notes
          <textarea
            name="note"
            rows={4}
            required={outcome === "notes"}
            maxLength={2000}
            defaultValue={log?.note}
            placeholder="What worked? What should we practice next?"
          />
        </label>
        <Problem text={error} />
        <div className="between">
          {log ? (
            <button
              type="button"
              className="subtle"
              disabled={busy}
              onClick={() => {
                if (confirm("Remove your team’s result and notes?"))
                  void run(
                    () => writeLog(team, item.id, null, log.revision),
                    () => done("Practice log removed."),
                  );
              }}
            >
              Remove log
            </button>
          ) : (
            <button type="button" className="secondary" onClick={dismiss}>
              Cancel
            </button>
          )}
          <button className="primary" disabled={busy || !outcome}>
            {busy ? "Saving…" : "Save log"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
