import { apiFetch } from "@/lib/api/client";

export const providerNames: Record<string, string> = {
  google: "Google",
  discord: "Discord",
  steam: "Steam",
  riot: "Riot Games",
  battlenet: "Battle.net",
};
export type Identity = {
  hasPicture?: boolean;
  provider: string;
  label: string | null;
  connectedAt: string;
};
export type Enrollment = { provider: string; reference: string };
export function getProviders() {
  return apiFetch<{
    available: string[];
    pending: (Enrollment & { label: string | null }) | null;
  }>("/auth/providers");
}

export function beginProvider(
  provider: string,
  redirect?: string,
  proof?: { currentPassword?: string; credential?: string },
) {
  return apiFetch<{ url: string }>("/auth/providers/" + provider + (proof ? "/link" : "/start"), {
    method: "POST",
    body: JSON.stringify({ redirect, ...proof }),
    redirectOnUnauthorized: !!proof,
  });
}
export function disconnectProvider(
  provider: string,
  proof: { currentPassword?: string; credential?: string },
) {
  return apiFetch<{ linked: boolean }>("/auth/providers/" + provider + "/link", {
    method: "DELETE",
    body: JSON.stringify(proof),
    redirectOnUnauthorized: true,
  });
}

export function identityError(value: string | null) {
  switch (value) {
    case "expired":
      return "This sign-in attempt expired. Please start again.";
    case "canceled":
      return "Connection canceled. Your account is unchanged.";
    case "failed":
      return "Couldn’t verify this account. Try again or use another sign-in method.";
    case "conflict":
      return "This account is already connected. Disconnect it from its current profile first.";
    default:
      return "";
  }
}
