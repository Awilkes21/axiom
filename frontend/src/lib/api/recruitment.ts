import { apiFetch } from "./client";

export type Listing = {
  id: number;
  accountId: number | null;
  teamId: number | null;
  titleId: number;
  name: string;
  roles: string;
  region: string;
  level: string;
  schedule: string;
  description: string;
  looking: boolean;
  updatedAt: string;
  invitable?: number[];
  application?: string | null;
};
export type Application = {
  id: number;
  accountId: number;
  teamId: number;
  titleId: number;
  teamName: string;
  name: string;
  roles: string | null;
  note: string;
  status: string;
  createdAt: string;
  hasProfile: boolean;
};
export type Mine = { managed: { id: number; pending: number }[]; listings: Listing[] };
type Page<T> = { items: T[]; more: boolean };
const base = "/recruitment";
export const mine = () => apiFetch<Mine>(base + "/mine");
export const board = (params: string) => apiFetch<Page<Listing>>(base + "?" + params);
export const profiles = (id: number) =>
  apiFetch<{ listings: Listing[] }>(base + "/players/" + id);
export const opening = (id: number) =>
  apiFetch<{ listing: Listing | null }>(base + "/teams/" + id);
export const applications = (team: number, page: number) =>
  apiFetch<Page<Application>>(base + "/applications?teamId=" + team + "&page=" + page);
export const saveListing = (
  body: FormData,
  teamId: number | null,
  titleId: number,
  looking: boolean,
) =>
  apiFetch<{ id: number }>(base + "/listings", {
    method: "POST",
    body: JSON.stringify({ ...Object.fromEntries(body), teamId, titleId, looking }),
  });
export const removeListing = (id: number) =>
  apiFetch<{ removed: boolean }>(base + "/listings/" + id, { method: "DELETE" });
export const apply = (id: number, note: string) =>
  apiFetch<{ id: number }>(base + "/listings/" + id + "/apply", {
    method: "POST",
    body: JSON.stringify({ note }),
  });
export const decide = (id: number, decision: "invite" | "withdraw" | "decline", role?: string) =>
  apiFetch<{ ok: boolean }>(base + "/applications/" + id, {
    method: "PATCH",
    body: JSON.stringify({ decision, role }),
  });
