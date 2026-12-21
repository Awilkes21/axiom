import { apiFetch } from "./client";
import type {
  Profile,
  Discovery,
  TeamProfile,
  Proposal,
  Activity,
  HistoryEntry,
} from "../discovery";

const auth = { auth: true, redirectOnUnauthorized: true };
function write<T>(path: string, method: string, body?: unknown) {
  return apiFetch<T>(path, {
    ...auth,
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
export const getCompetition = (teamId: number) =>
  apiFetch<TeamProfile>("/teams/" + teamId + "/competition", auth);
export const saveCompetition = (teamId: number, profile: Profile) =>
  write<{ saved: true }>("/teams/" + teamId + "/competition", "PUT", profile);
export const discover = (teamId: number, start: string) =>
  apiFetch<Discovery>("/teams/" + teamId + "/discovery?start=" + encodeURIComponent(start), auth);
export const savePartner = (teamId: number, other: number, add: boolean) =>
  write<{ favorite: boolean }>("/teams/" + teamId + "/partners/" + other, add ? "PUT" : "DELETE");
export const getActivity = (teamId: number) =>
  apiFetch<Activity>("/teams/" + teamId + "/activity?pending=1", auth);
export const propose = (offer: Proposal) => write<{ id: number }>("/offers", "POST", offer);
export const answerOffer = (
  id: number,
  teamId: number,
  decision: "accept" | "decline" | "withdraw",
) => write<{ status: string }>("/offers/" + id, "PATCH", { teamId, decision });

export const withdrawApplication = (id: number, teamId: number) =>
  write<{ withdrawn: true }>("/scrim-applications/" + id + "/withdraw", "PATCH", { teamId });
export const getHistory = (teamId: number, filter: string, offset: number) =>
  apiFetch<{ entries: HistoryEntry[]; more: boolean }>(
    "/teams/" +
      teamId +
      "/activity/history?" +
      new URLSearchParams({ filter, offset: String(offset) }),
    auth,
  );
