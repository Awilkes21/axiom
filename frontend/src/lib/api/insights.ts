import type { Session, PracticeLog } from "../insights";
import { apiFetch } from "./client";
export const getInsights = (team: number, start: Date, end: Date) =>
  apiFetch<{ sessions: Session[] }>(
    "/teams/" +
      team +
      "/insights?" +
      new URLSearchParams({ start: start.toISOString(), end: end.toISOString() }),
  );
export const writeLog = (
  team: number,
  id: number,
  log: Omit<PracticeLog, "revision"> | null,
  revision?: string,
) =>
  apiFetch<{ saved: boolean }>("/teams/" + team + "/scrims/" + id + "/log", {
    method: log ? "PUT" : "DELETE",
    body: JSON.stringify({ ...log, revision }),
  });
