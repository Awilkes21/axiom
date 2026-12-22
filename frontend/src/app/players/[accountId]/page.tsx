"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useWorkspace } from "@/components/layout/page-shell";
import { useRequest } from "@/hooks/use-request";
import { Title, Problem, Loading } from "@/components/ui";
import { Avatar } from "@/components/pictures";
import { Details, teamChoices } from "@/components/recruitment/listing";
import { mine, profiles } from "@/lib/api/recruitment";
import "@/components/recruitment/recruitment.css";

export default function Player() {
  const { accountId } = useParams<{ accountId: string }>();
  const router = useRouter();
  const { teams } = useWorkspace();
  const result = useRequest(accountId, () => profiles(+accountId));
  const own = useRequest("mine", mine);
  const first = result.data?.listings[0];
  if (result.loading) return <Loading />;
  return (
    <>
      <Title
        hint={<Link href="/teams?view=players">Find players</Link>}
        title={
          first ? (
            <span className="inline">
              <Avatar kind="player" id={+accountId} name={first.name} size={60} />
              {first.name}
            </span>
          ) : (
            "Player profile"
          )
        }
      >
        <Link className="secondary" href="/teams?view=players">
          Browse players
        </Link>
      </Title>
      <Problem text={result.error} retry={result.refresh} />
      <Problem text={own.error} retry={own.refresh} />
      <div className="stack">
        {result.data?.listings.map((l) => (
          <div className="panel player-sheet" key={l.id}>
            <Details
              compact
              listing={l}
              own={own.data ?? undefined}
              teams={teamChoices(teams, own.data ?? undefined)}
              refresh={(removed) => {
                if (removed && result.data?.listings.length === 1) {
                  router.replace("/teams?view=players");
                  return;
                }
                result.refresh();
                own.refresh();
              }}
            />
          </div>
        ))}
      </div>
    </>
  );
}
