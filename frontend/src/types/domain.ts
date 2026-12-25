export type User = {
  demoTeamId?: number;
  demoBooking?: { id: number; start: string };
  moderator?: boolean;
  identities?: import("@/lib/identities").Identity[];
  googleEnabled?: boolean;
  googleLinked?: boolean;
  hasPassword?: boolean;
  id: number;
  email: string;
  displayName: string | null;
  bio: string | null;
  timezone: string | null;
  discordHandle: string | null;
};

export type PracticeFormat = {
  id: number | null;
  name: string;
  lineupSize: number;
  teamCount: number;
  durationMinutes: number;
};
export type Team = {
  formatId?: number | null;
  lineupSize?: number | null;
  format: PracticeFormat;
  id: number;
  name: string;
  titleId: number;
  visibility: "public" | "private";
};

export type Game = {
  formats: PracticeFormat[];
  artwork?: number | null;
  id: number;
  slug: string;
  name: string;
  shortName: string | null;
};

export type TeamMember = {
  hasProfile?:boolean;
  accountId: number;
  teamId: number;
  displayName?: string | null;
  lineupRole?: "starter" | "sub" | "staff" | null;
  role: "player" | "sub" | "coach" | "manager" | "admin";
};

export type AccountSearchResult = {
  id: number;
  displayName: string | null;
};

export type TeamDetails = {
  team: Team;
  members: TeamMember[];
};

export type CalendarScrim = {
  seriesId?: string | null;
  postId?: number | null;
  hostTeamId: number;
  participants: { id: number; name: string }[];
  format: PracticeFormat;
  id: number;
  scheduledAt: string;
  endsAt: string;
  opponentBusy?: boolean;
  offer?: "sent" | "incoming" | null;
  opponent: {
    id: number;
    name: string;
  };
  status: string;
  requestedByTeamId?: number;
};

export type AvailabilitySlot = {
  startsAt: string;
  availableAccountIds: number[];
  unavailableAccountIds: number[];
  availableCount: number;
  memberCount: number;
  allAvailable: boolean;
};

export type TeamAvailability = {
  teamId: number;
  windowStart: string;
  windowEnd: string;
  mine: string[];
  unavailable: string[];
  overrideSlots: string[];
  weekly: { available: string[]; unavailable: string[]; timeZone: string } | null;
  slots: AvailabilitySlot[];
};

export type TeamInvitation = {
  id: number;
  teamId: number;
  teamName: string;
  invitedAccountId: number;
  invitedByAccountId: number;
  role: "player" | "sub" | "coach" | "manager" | "admin";
  status: "pending" | "accepted" | "declined" | "canceled";
  createdAt: string;
};

export type ScrimPost = {
  seriesId?: string | null;
  format: PracticeFormat;
  teamCount: number;
  scrimId?: number | null;
  id: number;
  hostTeamId: number;
  hostTeamName: string;
  hostBusy?: boolean;
  titleId: number;
  titleName: string;
  startsAt: string;
  endsAt: string;
  notes: string | null;
  status: "open" | "closed" | "canceled";
  createdByAccountId: number;
  createdAt: string;
};

export type ScrimApplication = {
  id: number;
  scrimPostId: number;
  requestingTeamId: number;
  requestingTeamName: string;
  requestingBusy?: boolean;
  requestedByAccountId: number;
  message: string | null;
  status: "pending" | "accepted" | "rejected" | "withdrawn";
  createdAt: string;
};

export type ConversationTeam = Team;

export type Conversation = {
  id: number;
  conversationType: "team" | "player";
  team1: ConversationTeam;
  team2: ConversationTeam;
  otherTeam: ConversationTeam;
  scrimPostId: number | null;
  scrimApplicationId: number | null;
  latestMessage: {
    id: number;
    body: string;
    messageType: ConversationMessage["messageType"];
    senderTeamId: number | null;
    createdAt: string;
  } | null;
  createdAt: string;
  updatedAt: string;
};

export type ConversationMessage = {
  id: number;
  conversationId: number;
  senderTeamId: number | null;
  senderTeamName: string | null;
  senderAccountId: number | null;
  senderDisplayName: string | null;
  body: string;
  messageType: "message" | "scrim_request" | "scrim_response" | "system";
  metadata: Record<string, unknown>;
  createdAt: string;
};
