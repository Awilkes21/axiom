"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ChevronDown, X, UserRound } from "lucide-react";
import { getGames, getMyTeams, getCurrentUser } from "@/lib/api/endpoints";
import { setRealtimeTeamSubscriptions } from "@/lib/realtime/events";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { useRequest } from "@/hooks/use-request";
import type { Game, Team, User } from "@/types/domain";
import { PublicShell } from "./public-shell";
import { Pictures, Avatar } from "../pictures";
import { GameIcon, gameOptionStyle } from "../game-icon";
import { LocalClock } from "./local-clock";
import { ThemeToggle } from "./theme-toggle";
import { PortfolioGuide } from "./portfolio-guide";
import { Brand, Loading, Problem } from "@/components/ui";

type Workspace = {
  games: Game[];
  teams: Team[];
  team?: Team;
  user?: User;
  game?: Game;
  refresh: () => void;
  notify: (text: string) => void;
  remember: (id: number) => void;
};
const Context = createContext<Workspace | null>(null);
export function useWorkspace() {
  return useContext(Context)!;
}
const links = [
  ["/dashboard", "Schedule"],
  ["/scrims/marketplace", "Find scrims"],
  ["/teams", "Teams"],
  ["/messages", "Messages"],
  ["/games", "Games"],
];
const preference = "axiom.team";
export function PageShell({ children }: { children: ReactNode }) {
  const route = usePathname();
  if (route === "/login" || route === "/signup") return children;
  if (["/", "/support", "/privacy", "/terms"].includes(route))
    return <PublicShell>{children}</PublicShell>;
  return <WorkspaceShell>{children}</WorkspaceShell>;
}
function WorkspaceShell({ children }: { children: ReactNode }) {
  const path = usePathname(),
    params = useSearchParams(),
    router = useRouter();

  const [saved, setSaved] = useState(0);
  const [notice, tell] = useState("");
  const catalog = useRequest("games", getGames);
  const profile = useRequest<{ user?: User }>("user", getCurrentUser);
  const signed = !!profile.data?.user;
  const memberships = useRequest(signed ? "teams" : null, getMyTeams);
  useEffect(() => {
    localStorage.removeItem("axiom.jwt");
    const reload = (event: StorageEvent) => {
      if (event.key === "axiom.sessionChanged") location.reload();
    };
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, []);
  useEffect(() => {
    setSaved(Number(localStorage.getItem(preference)));
    if (profile.data && !signed)
      router.replace("/login?redirect=" + encodeURIComponent(path + window.location.search));
  }, [path, router, signed, profile.data]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => tell(""), 4200);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    setRealtimeTeamSubscriptions(memberships.data?.teams.map((t) => t.id) ?? []);
  }, [memberships.data]);

  const teams = memberships.data?.teams ?? [],
    games = catalog.data?.games ?? [];
  const title = Number(params.get("titleId"));
  const teamId = path.startsWith("/teams/")
    ? Number(path.split("/")[2])
    : Number(params.get("teamId"));
  const choices = title ? teams.filter((t) => t.titleId === title) : teams;
  const team =
    choices.find((t) => t.id === teamId) ??
    choices.find((t) => t.id === saved) ??
    choices.find((t) => t.id === profile.data?.user?.demoTeamId) ??
    choices[0];
  useEffect(() => {
    if (teamId && team?.id === teamId) {
      localStorage.setItem(preference, String(teamId));
      setSaved(teamId);
    }
  }, [teamId, team?.id]);
  const game = games.find((g) => g.id === (title || team?.titleId));
  if (profile.loading || (!profile.error && !signed)) return <Loading />;
  const user = profile.data?.user;
  function remember(id: number) {
    localStorage.setItem(preference, String(id));
    setSaved(id);
  }
  function switchTeam(id: number) {
    remember(id);
    if (path.startsWith("/teams/"))
      router.push("/teams/" + id + (path.endsWith("/insights") ? "/insights" : ""));
    else if (path.startsWith("/games/") || path === "/games") router.push("/dashboard");
    else router.push(path + "?teamId=" + id);
  }
  const loading = catalog.loading || profile.loading || memberships.loading;
  const error = profile.error || memberships.error || catalog.error;
  function refresh() {
    memberships.refresh();
    profile.refresh();
  }
  return (
    <Context.Provider value={{ teams, team, games, user, game, refresh, notify: tell, remember }}>
      <Pictures key={user?.id}>
        <a href="#content" className="skip">
          Skip to content
        </a>
        <header className="mast">
          <div className="shell">
            <Brand href="/dashboard" />
            <nav aria-label="Primary">
              {links.map(([href, label]) => {
                const current =
                  path === href ||
                  (href === "/dashboard" && path === "/scrims") ||
                  (href === "/teams" &&
                    (path.startsWith("/teams/") || path.startsWith("/players/"))) ||
                  (href === "/games" && path.startsWith("/games/"));
                return (
                  <Link key={href} aria-current={current ? "page" : undefined} href={href}>
                    {label}
                  </Link>
                );
              })}
            </nav>
            <div className="account">
              {teams.length > 0 && (
                <label className="switch">
                  {team && (
                    <Avatar
                      kind="team"
                      id={team.id}
                      name={team.name}
                      size={24}
                      fallback={<GameIcon game={games.find((g) => g.id === team.titleId)} />}
                    />
                  )}
                  <span className="team-name">{team?.name ?? "Choose team"}</span>
                  <ChevronDown />
                  <select
                    aria-label="Active team"
                    value={team?.id ?? ""}
                    onChange={(e) => switchTeam(+e.target.value)}
                  >
                    {!team && (
                      <option value="" disabled>
                        Choose team
                      </option>
                    )}
                    {teams.map((t) => {
                      const title = games.find((g) => g.id === t.titleId);
                      return (
                        <option key={t.id} value={t.id} style={gameOptionStyle(title)}>
                          {t.name} · {title?.name}
                        </option>
                      );
                    })}
                  </select>
                </label>
              )}
              <ThemeToggle />
              {!user?.demoTeamId && (
                <Link
                  className="profile-link"
                  aria-label={"Profile " + (user?.displayName?.slice(0, 2).toUpperCase() ?? "")}
                  title={user?.displayName || "Profile"}
                  href="/profile"
                >
                  {user ? (
                    <Avatar
                      kind="player"
                      id={user.id}
                      name={user.displayName ?? ""}
                      size={34}
                      fallback={user.displayName?.slice(0, 2).toUpperCase() || <UserRound />}
                    />
                  ) : (
                    <UserRound />
                  )}
                </Link>
              )}
            </div>
            <Realtime notify={tell} />
          </div>
        </header>
        <main className="shell" id="content">
          {user?.demoTeamId && (
            <PortfolioGuide teamId={user.demoTeamId} booking={user.demoBooking} />
          )}
          {error ? (
            <Problem
              text={error}
              retry={() => {
                refresh();
                catalog.refresh();
              }}
            />
          ) : loading ? (
            <Loading />
          ) : (
            <LocalClock key={user?.id} accountId={user?.id}>
              {children}
            </LocalClock>
          )}
        </main>
        {notice && (
          <div className="toast" role="status">
            {notice}
            <button className="icon" aria-label="Dismiss" onClick={() => tell("")}>
              <X />
            </button>
          </div>
        )}
      </Pictures>
    </Context.Provider>
  );
}
function Realtime({ notify }: { notify: (s: string) => void }) {
  const path = usePathname();
  useRealtimeEvents((event) => {
    if (event.message && (path !== "/messages" || event.type !== "message:created"))
      notify(event.message);
  });
  return null;
}
