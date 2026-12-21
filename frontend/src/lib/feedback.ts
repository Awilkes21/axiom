import { apiFetch } from "./api/client";

export const reasons = {
  no_show: "No-show",
  conduct: "Harassment or misconduct",
  rules: "Broken practice agreement",
  spam: "Spam or misrepresentation",
  other: "Other",
};
export const statuses = {
  open: "Submitted",
  reviewing: "In review",
  resolved: "Resolved",
  dismissed: "Dismissed",
};
export type Review = {
  recommend: boolean;
  punctual: boolean;
  communication: boolean;
  note: string;
};
export type Summary = {
  total: number;
  recommend: number;
  punctual: number;
  communication: number;
};
export type Incident = {
  id: number;
  reason: keyof typeof reasons;
  details: string;
  status: keyof typeof statuses;
};
export type Opponent = {
  id: number;
  name: string;
  review: Review | null;
  report: Incident | null;
};
export type Case = Incident & {
  reporter: string;
  opponent: string;
  reporterId: number;
  opponentId: number;
  game: string;
  start: string;
  createdAt: string;
  scrimId: number;
  decision: string;
};

const auth = { auth: true, redirectOnUnauthorized: true };
export function submitFeedback(
  team: number,
  scrim: number,
  opponent: number,
  action: "report" | "review" | "remove",
  body?: object,
) {
  return apiFetch<{ id?: number; saved?: boolean }>(
    "/teams/" +
      team +
      "/scrims/" +
      scrim +
      "/opponents/" +
      opponent +
      (action === "report" ? "/report" : "/review"),
    {
      ...auth,
      method: action === "remove" ? "DELETE" : action === "report" ? "POST" : "PUT",
      body: JSON.stringify(body),
    },
  );
}
export function getReports(closed: boolean, offset: number) {
  return apiFetch<{ reports: Case[]; more: boolean }>(
    "/moderation/reports?closed=" + closed + "&offset=" + offset,
    auth,
  );
}
export function decideReport(report: Case, status: Incident["status"], decision: string) {
  return apiFetch<{ status: string }>("/moderation/reports/" + report.id, {
    ...auth,
    method: "PATCH",
    body: JSON.stringify({ status, previous: report.status, decision }),
  });
}
