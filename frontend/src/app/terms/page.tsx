import Link from "next/link";
import { Guide } from "@/components/public-guide";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Terms of Service · Axiom",
  description: "The rules for using Axiom to manage teams, schedule scrims and share feedback.",
};

export default function Terms() {
  return (
    <Guide
      policy
      title="Terms of Service"
      intro="These terms cover your use of Axiom to organize competitive practice. Read them before creating an account or managing a team."
      topics={[
        {
          id: "accounts",
          title: "Your account",
          body: (
            <>
              <p>
                By using Axiom, you agree to these terms. Use the service only if you can agree to
                them under the rules that apply to you. Obtain a parent’s or guardian’s permission
                when required.
              </p>
              <p>
                Use an email address and sign-in methods you control. Keep your credentials
                private. Give each teammate a separate account and assign the appropriate role.
                Only act for a team when you have its permission.
              </p>
            </>
          ),
        },
        {
          id: "practice",
          title: "Practice commitments",
          body: (
            <>
              <p>
                Keep listings, availability and team details accurate. Before confirming a scrim,
                check the time, format, server and opponent. Tell the other team promptly if you
                need to reschedule or cancel.
              </p>
              <p>
                Axiom records the arrangements teams make. A confirmed booking doesn’t guarantee
                attendance, player identity, skill level or match quality. Teams remain
                responsible for running their practice and following the rules of the game and
                platform they use.
              </p>
            </>
          ),
        },
        {
          id: "conduct",
          title: "Fair play and safety",
          body: (
            <>
              <p>
                Respect other players. Don’t harass, threaten, impersonate or discriminate against
                anyone. Don’t share private information without permission, spam teams,
                misrepresent your roster or arrange cheating.
              </p>
              <p>
                Use only the accounts, teams and conversations you’re authorized to access. Don’t
                bypass permissions, disrupt the service, collect player information in bulk or
                misuse invitations and notifications.
              </p>
            </>
          ),
        },
        {
          id: "integrations",
          title: "Content and integrations",
          body: (
            <>
              <p>
                You keep your rights to the material you post. Only submit content you have
                permission to share. You allow Axiom to store, process and display it as needed to
                provide the service, deliver your chosen integrations and handle reports.
              </p>
              <p>
                Check who has access before connecting a Discord channel. External services have
                their own terms. The <Link href="/privacy">Privacy Policy</Link> describes how
                Axiom handles account, team and activity information.
              </p>
            </>
          ),
        },
        {
          id: "reports",
          title: "Feedback and enforcement",
          body: (
            <>
              <p>
                Base reviews on your team’s experience. File reports in good faith. Don’t
                manipulate ratings or use reports to retaliate against opponents. See{" "}
                <Link href="/support#reports">how to report a scrim</Link>.
              </p>
              <p>
                Moderators can review reports and resolve or dismiss them. A report alone doesn’t
                impose a penalty. Access may be restricted to address misuse, protect players or
                comply with applicable law.
              </p>
            </>
          ),
        },
        {
          id: "service",
          title: "Service changes and leaving",
          body: (
            <>
              <p>
                Features and availability can change. Keep a separate copy of critical match
                details in case of an interruption. We’ll post updates to these terms here with a
                revised date. These terms do not limit rights that applicable law protects.
              </p>
              <p>
                You may stop using Axiom at any time. Before leaving, hand over any teams you
                manage and address pending bookings. See the{" "}
                <Link href="/privacy#choices">account and data controls</Link> for information
                about deletion.
              </p>
            </>
          ),
        },
      ]}
    />
  );
}
