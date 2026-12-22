import type { Enrollment } from "@/lib/identities";
import { apiFetch } from "@/lib/api/client";
import type {
  AccountSearchResult,
  CalendarScrim,
  Conversation,
  ConversationMessage,
  Game,
  TeamAvailability,
  ScrimApplication,
  ScrimPost,
  Team,
  TeamDetails,
  TeamMember,
  TeamInvitation,
  User,
} from "@/types/domain";

export function googleSignIn(credential: string) {
  return apiFetch<{ user: User }>("/auth/google", {
    method: "POST",
    body: JSON.stringify({ credential }),
  });
}

export function changeGoogleLink(currentPassword: string, credential?: string) {
  return apiFetch<{ linked: boolean }>("/auth/google/link", {
    method: credential ? "POST" : "DELETE",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ currentPassword, credential }),
  });
}

export function loginUser(email: string, password: string, connect?: Enrollment) {
  return apiFetch<{ user: User }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password, connect }),
  });
}

export function signupUser(
  email: string,
  password: string,
  displayName?: string,
  connect?: Enrollment,
) {
  return apiFetch<{ user: User }>("/auth/signup", {
    method: "POST",
    body: JSON.stringify({ email, password, connect, displayName: displayName?.trim() || null }),
  });
}

export function logout() {
  return apiFetch<{ message: string }>("/auth/logout", {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export async function getCurrentUser() {
  const result = await apiFetch<{ user: User }>("/profile", { auth: true });
  return result.error?.status === 401 ? { data: { user: undefined }, error: null } : result;
}

export function updateCurrentUser(payload: {
  email?: string;
  displayName?: string;
  bio?: string;
  timezone?: string;
  discordHandle?: string;
  password?: string;
  currentPassword?: string;
  credential?: string;
}) {
  return apiFetch<{ user: User }>("/profile", {
    method: "PATCH",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify(payload),
  });
}

export function getTeamDetails(teamId: number) {
  return apiFetch<TeamDetails>(`/teams/${teamId}`, {
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function updateTeam(
  teamId: number,
  payload: {
    name?: string;
    visibility?: "public" | "private";
    titleId?: number;
    formatId?: number | null;
    lineupSize?: number | null;
  },
) {
  return apiFetch<{ team: Team }>(`/teams/${teamId}`, {
    method: "PATCH",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify(payload),
  });
}

export function createTeamInvitation(
  teamId: number,
  accountId: number,
  role: "player" | "sub" | "coach" | "manager" | "admin",
) {
  return apiFetch<{ invitation: TeamInvitation }>(`/teams/${teamId}/invitations`, {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ accountId, role }),
  });
}

export function listMyTeamInvitations() {
  return apiFetch<{ invitations: TeamInvitation[] }>("/team-invitations", {
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function respondToTeamInvitation(invitationId: number, decision: "accepted" | "declined") {
  return apiFetch<{ invitation: TeamInvitation }>(`/team-invitations/${invitationId}/respond`, {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ decision }),
  });
}

export function updateTeamMemberRole(
  teamId: number,
  accountId: number,
  role: TeamMember["role"],
  lineupRole?: TeamMember["lineupRole"],
) {
  return apiFetch<{ membership: { accountId: number; teamId: number; role: string } }>(
    `/teams/${teamId}/members/${accountId}/role`,
    {
      method: "PATCH",
      auth: true,
      redirectOnUnauthorized: true,
      body: JSON.stringify({ role, lineupRole }),
    },
  );
}

export function removeTeamMember(teamId: number, accountId: number) {
  return apiFetch<{ message: string }>(`/teams/${teamId}/members/${accountId}`, {
    method: "DELETE",
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function leaveTeam(teamId: number) {
  return apiFetch<{ message: string }>(`/teams/${teamId}/leave`, {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function getMyTeams() {
  return apiFetch<{ teams: Team[] }>("/teams", {
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function createTeam(
  name: string,
  titleId: number,
  visibility: "public" | "private",
  practice: Pick<Team, "formatId" | "lineupSize">,
) {
  return apiFetch<{ team: Team }>("/teams", {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ name, titleId, visibility, ...practice }),
  });
}

export function getGames() {
  return apiFetch<{ games: Game[] }>("/games");
}

export function searchPublicTeams(query: string) {
  const encoded = encodeURIComponent(query);
  return apiFetch<{ teams: Team[] }>(`/teams/search?q=${encoded}`, {
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function searchAccounts(query: string) {
  const encoded = encodeURIComponent(query);
  return apiFetch<{ accounts: AccountSearchResult[] }>(`/accounts/search?q=${encoded}`, {
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function getUpcomingScrims(teamId: number, upcoming = true) {
  return apiFetch<{ teamId: number; upcoming: boolean; scrims: CalendarScrim[] }>(
    `/teams/${teamId}/scrims?upcoming=${upcoming}`,
    {
      auth: true,
      redirectOnUnauthorized: true,
    },
  );
}

export function getTeamAvailability(teamId: number, start: string, days = 7) {
  const params = new URLSearchParams({ start, days: String(days) });
  return apiFetch<TeamAvailability>(`/teams/${teamId}/availability?${params.toString()}`, {
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function updateTeamAvailability(
  teamId: number,
  payload: {
    windowStart: string;
    windowEnd: string;
    slots: string[];
    unavailable?: string[];
    unknown?: string[];
    timeZone?: string;
    scope?: "weekly" | "changes" | "inherit";
  },
) {
  return apiFetch<{ teamId: number; windowStart: string; windowEnd: string; mine: string[] }>(
    `/teams/${teamId}/availability`,
    {
      method: "PUT",
      auth: true,
      redirectOnUnauthorized: true,
      body: JSON.stringify(payload),
    },
  );
}

export type Occurrence = {
  titleId: number;
  format: import("@/types/domain").PracticeFormat;
  id: number;
  revision: string;
  start: string;
  end: string;
  status: string;
};
export function leaveLobby(id: number, teamId: number) {
  return apiFetch<{ left: true }>("/scrims/" + id + "/leave", {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ teamId }),
  });
}
export function readPractice(key: string) {
  return apiFetch<{ dates: Occurrence[]; teamId: number }>("/practice/" + key, {
    auth: true,
    redirectOnUnauthorized: true,
  });
}
export function changePractice(
  key: string,
  payload: {
    scope: "one" | "series";
    action: "edit" | "cancel";
    durationMinutes: number;
    formatId?: number;
    dates: Pick<Occurrence, "id" | "revision" | "start">[];
  },
) {
  return apiFetch<{ count: number; offerId?: number }>("/practice/" + key, {
    method: "PATCH",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify(payload),
  });
}
export function createScrim(
  team1Id: number,
  team2Id: number,
  scheduledAt: string,
  durationMinutes?: number,
  additionalStarts: string[] = [],
) {
  return apiFetch<{
    scrim: { id: number; team1Id: number; team2Id: number; scheduledAt: string; status: string };
  }>("/scrims", {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ team1Id, team2Id, scheduledAt, durationMinutes, additionalStarts }),
  });
}

export function respondToScrimInvite(scrimId: number, decision: "accepted" | "rejected") {
  return apiFetch<{
    scrim: { id: number; team1Id: number; team2Id: number; scheduledAt: string; status: string };
  }>(`/scrims/${scrimId}/respond`, {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ decision }),
  });
}

export function cancelScrim(scrimId: number, teamId: number) {
  return apiFetch<{
    scrim: { id: number; team1Id: number; team2Id: number; scheduledAt: string; status: string };
  }>(`/scrims/${scrimId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ teamId }),
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function createScrimPost(
  hostTeamId: number,
  startsAt: string,
  endsAt: string,
  notes?: string,
  additionalStarts: string[] = [],
) {
  return apiFetch<{ post: ScrimPost }>("/scrim-posts", {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ hostTeamId, startsAt, endsAt, notes, additionalStarts }),
  });
}

export function listScrimPosts(filters?: {
  status?: "open" | "closed" | "canceled";
  titleId?: number;
  hostTeamId?: number;
}) {
  const params = new URLSearchParams();
  if (filters?.status) {
    params.set("status", filters.status);
  }
  if (filters?.titleId !== undefined) {
    params.set("titleId", String(filters.titleId));
  }
  if (filters?.hostTeamId !== undefined) {
    params.set("hostTeamId", String(filters.hostTeamId));
  }

  const query = params.toString();
  return apiFetch<{ posts: ScrimPost[] }>(`/scrim-posts${query ? `?${query}` : ""}`, {
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function applyToScrimPost(postId: number, requestingTeamId: number, message?: string) {
  return apiFetch<{ application: ScrimApplication }>(`/scrim-posts/${postId}/applications`, {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ requestingTeamId, message }),
  });
}

export function listScrimPostApplications(postId: number) {
  return apiFetch<{ applications: ScrimApplication[] }>(`/scrim-posts/${postId}/applications`, {
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function listMyScrimApplications() {
  return apiFetch<{ applications: ScrimApplication[] }>("/scrim-applications/mine", {
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function decideScrimApplication(applicationId: number, decision: "accepted" | "rejected") {
  return apiFetch<{ application: ScrimApplication }>(
    `/scrim-applications/${applicationId}/decision`,
    {
      method: "PATCH",
      auth: true,
      redirectOnUnauthorized: true,
      body: JSON.stringify({ decision }),
    },
  );
}

export function listConversations() {
  return apiFetch<{ conversations: Conversation[] }>("/conversations", {
    auth: true,
    redirectOnUnauthorized: true,
  });
}

export function createConversation(teamId: number, recipientTeamId: number) {
  return apiFetch<{ conversationId: number }>("/conversations", {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ teamId, recipientTeamId }),
  });
}

export function listConversationMessages(conversationId: number) {
  return apiFetch<{ messages: ConversationMessage[] }>(
    `/conversations/${conversationId}/messages`,
    {
      auth: true,
      redirectOnUnauthorized: true,
    },
  );
}

export function sendConversationMessage(
  conversationId: number,
  senderTeamId: number,
  body: string,
) {
  return apiFetch<{ message: ConversationMessage }>(`/conversations/${conversationId}/messages`, {
    method: "POST",
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify({ senderTeamId, body }),
  });
}
