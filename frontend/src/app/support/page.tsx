import Link from "next/link";
import { Guide } from "@/components/public-guide";
import { ConnectionTest } from "@/components/connection-test";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Support · Axiom",
  description:
    "Help with Axiom accounts, rosters, scrim bookings, local time, Discord notifications and reports.",
};

export default function Support() {
  return (
    <Guide
      title="Support"
      intro={
        <>
          Find answers about your account, team and schedule. If Axiom won’t load,{" "}
          <a href="#connection">check your connection</a>.
        </>
      }
      topics={[
        {
          id: "account",
          title: "Sign-in and accounts",
          body: (
            <>
              <details>
                <summary>How do I get back into my account?</summary>
                <p>
                  Use the same method you used to <Link href="/login">sign in</Link> last time. If
                  you forgot your password, try an account you already connected. Axiom doesn’t
                  offer email password resets yet. Creating another account won’t restore your
                  teams.
                </p>
              </details>
              <details>
                <summary>Why does my usual sign-in open a signup form?</summary>
                <p>
                  The provider account you selected may be new to Axiom. Choose{" "}
                  <strong>Use another method</strong>, sign in with your original account, then
                  open <Link href="/profile">Profile</Link> and check{" "}
                  <strong>Connected accounts</strong>. Connecting or removing a sign-in method
                  signs you out on every device.
                </p>
              </details>
              <details>
                <summary>How do I change my picture or team logo?</summary>
                <p>
                  Open <Link href="/profile">Profile</Link> for your picture. Team admins and
                  managers can change the logo in <strong>Team settings → General</strong>. Upload
                  a JPEG, PNG or WebP up to 8 MB. Drag to reposition, adjust the zoom and save.
                  Use <strong>Remove</strong> to clear a saved picture.
                </p>
                <p>
                  To import your own Google or Discord photo, sign in again with the connected
                  account. If it supplies a photo, you can preview it in Profile before saving.
                </p>
              </details>
              <details>
                <summary>How do I update my email or password?</summary>
                <p>
                  Open <Link href="/profile">Profile</Link>, change the relevant field and confirm
                  your current password. If you use Google alone, add a password with Google
                  confirmation before changing your email. New passwords need at least 15
                  characters.
                </p>
              </details>
            </>
          ),
        },
        {
          id: "teams",
          title: "Teams and invitations",
          body: (
            <>
              <details>
                <summary>How do I join or create a team?</summary>
                <p>
                  Browse <Link href="/teams?view=openings">Find a team</Link> and send an
                  application, or ask a manager for a direct invitation. Accept the invitation in{" "}
                  <Link href="/teams">Teams</Link>. To start your own roster, open{" "}
                  <Link href="/games">Games</Link>, pick a title and select{" "}
                  <strong>Create team</strong>.
                </p>
              </details>
              <details>
                <summary>How do I find players or manage applications?</summary>
                <p>
                  Browse <Link href="/teams?view=players">Find players</Link> for published
                  profiles. Players can publish one profile per game. Turn on{" "}
                  <strong>List me in Find players</strong> to appear in search. A profile is
                  optional when applying.
                </p>
                <p>
                  Admins and managers can post one opening per public team. In{" "}
                  <Link href="/teams?view=applications">Applications</Link>, choose a team to
                  review requests or My applications to check your own. Closing an opening ends
                  pending requests. Invitations already sent remain available in Teams.
                </p>
              </details>
              <details>
                <summary>Why can’t I book a scrim?</summary>
                <p>
                  Check the active team at the top of your workspace. Managers and admins can post
                  openings, invite opponents and confirm bookings. A starting spot on the roster
                  doesn’t grant scheduling permissions.
                </p>
              </details>
            </>
          ),
        },
        {
          id: "schedule",
          title: "Scheduling and time zones",
          body: (
            <>
              <details>
                <summary>Why is my scrim showing a different time?</summary>
                <p>
                  Check the time zone on this device. Axiom displays the same booking in each
                  player’s local time. Your home time zone is for reference. Switch between
                  12-hour and 24-hour time in <Link href="/profile">Profile</Link>.
                </p>
              </details>
              <details>
                <summary>Where do I set availability?</summary>
                <p>
                  In <Link href="/dashboard">Schedule</Link>, open{" "}
                  <strong>My availability</strong>. Use <strong>Weekly hours</strong> for your
                  usual times and <strong>This week</strong> for exceptions. Save your changes.{" "}
                  <Link href="/dashboard?view=best">Best times</Link> checks that the same players
                  can cover every half hour of a block.
                </p>
              </details>
              <details>
                <summary>Why hasn’t a proposed time changed on my calendar?</summary>
                <p>
                  Each team must approve the same change. The original booking stays on the
                  schedule until everyone agrees. Check{" "}
                  <Link href="/scrims/marketplace">Find scrims</Link> under{" "}
                  <strong>My activity</strong> for pending replies and conflicts.
                </p>
              </details>
              <details>
                <summary>Why aren’t Discord reminders arriving?</summary>
                <p>
                  Ask a manager to open <strong>Team settings → Discord</strong>, check the
                  selected events and use <strong>Manage → Send test</strong>. Confirm the channel
                  permissions in Discord. Connecting Discord for sign-in doesn’t set up
                  notifications.
                </p>
              </details>
            </>
          ),
        },
        {
          id: "reports",
          title: "Practice logs, reviews and reports",
          body: (
            <>
              <details>
                <summary>Who can see our scrim history?</summary>
                <p>
                  Only members of the teams in a booking can see it after the scheduled start.
                  Public profiles show aggregate ratings and reliability once enough teams have
                  contributed. Managers can find past bookings under{" "}
                  <strong>Find scrims → My activity → History</strong>.
                </p>
              </details>
              <details>
                <summary>Can we track practice without sharing scores?</summary>
                <p>
                  In <strong>Teams → Insights</strong>, coaches, managers and admins can log
                  practice after a booking ends. Choose <strong>Played without a result</strong>
                  to count a session. Minutes and coaching notes are optional. You can also save
                  notes alone or mark a session as not played.
                </p>
                <p>
                  Axiom never imports match history. Only your team’s logged wins, draws and
                  losses affect its win rate. Placements are tracked separately. Use
                  <strong> Edit log</strong> to change or remove an entry.
                </p>
              </details>
              <details>
                <summary>How do I report a no-show or misconduct?</summary>
                <p>
                  After the scheduled end, a manager or admin can open{" "}
                  <Link href="/scrims/marketplace">Find scrims</Link> and go to{" "}
                  <strong>My activity → History → Ended bookings</strong>. Select the opponent and{" "}
                  <strong>Report an issue</strong>. Describe the incident without including
                  credentials or unrelated personal information. Follow the case under{" "}
                  <strong>Team reports</strong>.
                </p>
              </details>
              <details>
                <summary>How is the opponent rating calculated?</summary>
                <p>
                  The rating gives equal weight to willingness to scrim again, punctuality and
                  clear communication. Eight positive answers out of nine give a team 4.4 out of
                  5. Select the rating on a team profile to see the breakdown.
                </p>
                <p>
                  Ratings appear after three distinct opponents with different reviewers
                  contribute. We use the latest review per opponent and one vote per reviewer.
                  Reply times, cancellations, reports and results have no effect on the rating.
                </p>
              </details>
              <details>
                <summary>Can the other team read my notes?</summary>
                <p>
                  Review notes stay with your team’s management. Review summaries appear only
                  after enough independent feedback. Reports go to a separate moderation queue and
                  don’t count toward reviews.
                </p>
              </details>
            </>
          ),
        },
        {
          id: "connection",
          title: "Connection check",
          body: (
            <>
              <p>
                Test whether this browser can reach Axiom and its scheduling database. This check
                doesn’t test third-party sign-in or Discord delivery.
              </p>
              <ConnectionTest />
            </>
          ),
        },
      ]}
    />
  );
}
