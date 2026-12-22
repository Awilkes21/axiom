import Link from "next/link";
import { Guide } from "@/components/public-guide";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Privacy Policy · Axiom",
  description:
    "What Axiom stores, who can see team schedules and feedback, and how to manage your information.",
};

export default function Privacy() {
  return (
    <Guide
      policy
      title="Privacy Policy"
      intro="Axiom uses account and team information to arrange practice. This page explains what teammates, opponents and service providers can see."
      topics={[
        {
          id: "collection",
          title: "Information we collect",
          body: (
            <>
              <p>
                <strong>Account details.</strong> We store your email address and, if you set a
                password, a password hash. You can add a display name, bio, home time zone and
                Discord handle. Connected sign-in methods provide an account identifier and may
                provide an email address or account label.
              </p>
              <p>
                <strong>Pictures.</strong> We keep resized copies of profile pictures and team
                logos. Google and Discord may supply a private photo reference at sign-in. We
                fetch a preview only when you ask and publish a copy when you save it.
                Disconnecting removes the reference. To remove a saved picture, use Profile or
                Team settings.
              </p>
              <p>
                <strong>Team activity.</strong> We store rosters, roles, availability, team
                settings, invitations, scrim openings, applications, offers, bookings, messages,
                reviews and reports. Team managers may supply competitive details such as level,
                server preferences and practice goals.
              </p>
              <p>
                <strong>Technical records.</strong> Service logs can include IP addresses, request
                times, routes, response codes, request identifiers and account IDs. We use these
                records to investigate errors and protect accounts.
              </p>
            </>
          ),
        },
        {
          id: "use",
          title: "How we use it",
          body: (
            <>
              <p>
                We use your information to sign you in, manage permissions, deliver messages and
                notifications, prevent scheduling conflicts and review reported conduct.
              </p>
              <p>
                Axiom compares availability, team preferences and past practice to suggest times
                and opponents. Managers choose whether to invite, apply or accept. The
                availability suggestions don’t commit you to a booking.
              </p>
            </>
          ),
        },
        {
          id: "sharing",
          title: "Who can see what",
          body: (
            <>
              <p>
                <strong>Teammates</strong> can see team availability, messages shared with the
                team and the team schedule. People in a conversation can read its messages.
              </p>
              <p>
                <strong>Other players</strong> signed in to Axiom can see public team profiles and
                rosters. Managers can find players by display name or exact email. Search results
                and rosters omit email addresses. Teams can share overlapping availability without
                showing each player’s answers.
              </p>
              <p>
                <strong>Scrim bookings</strong> are private to members of the participating
                teams. Teams can advertise open practice slots in Find scrims. Those listings can
                show the time and number of teams already booked while the lobby is open.
              </p>
              <p>
                <strong>Recruitment.</strong> Anyone signed in can view published player profiles,
                including display names, pictures and the game details you enter. Turning off List
                me in Find players removes the profile from search. Remove each game profile to
                unpublish it. Public teams can advertise roster openings.
              </p>
              <p>
                We store applications and their outcomes. Only the applicant and the team’s
                current admins and managers can read the application message. Withdrawing a
                pending application removes it from the team’s inbox and keeps it in your history.
              </p>
              <p>
                <strong>Pictures</strong> are visible to people who can see your roster or read
                your messages. Team logos are also visible to teams that share a conversation or
                scrim with you. Anyone signed in can see public roster pictures and the logos of
                teams advertising upcoming open scrims.
              </p>
              <p>
                <strong>Practice logs</strong> contain optional results, minutes and coaching
                notes entered by your team. Only your team’s coaches, managers and admins can
                read, change or remove them. Opponent reviews and Discord notifications exclude
                these logs.
              </p>
              <p>
                <strong>Scheduling reliability.</strong> We record when teams receive and answer
                practice requests and which team cancels a confirmed booking. People signed in can
                see aggregate reply rates, median response times and team cancellation rates on
                public profiles once there is enough activity. These summaries omit individual
                bookings. Private profiles remain visible only to members.
              </p>
              <p>
                <strong>Reviews and reports</strong> have different audiences. Team managers can
                see their own review notes. Other teams can see aggregate feedback after three
                distinct opponents with different reviewers contribute. Reports are available to
                authorized moderators and the submitting team’s management. Moderator decisions
                can include internal notes.
              </p>
            </>
          ),
        },
        {
          id: "providers",
          title: "Connected services",
          body: (
            <>
              <p>
                Hosting and infrastructure providers process data to run the service. External
                sign-in providers handle authentication under their own policies. When Google
                sign-in is enabled, the access page loads the Google sign-in button directly from
                Google. Axiom uses its own session after verification.
              </p>
              <p>
                When a team connects Discord, Axiom stores an encrypted webhook URL and sends
                selected notifications to the chosen channel. Anyone with channel access may see
                them. Disconnecting the channel stops future deliveries but doesn’t remove posts
                already sent to Discord.
              </p>
            </>
          ),
        },
        {
          id: "storage",
          title: "Cookies and storage",
          body: (
            <>
              <p>
                Axiom uses cookies to keep you signed in and verify sign-in attempts. A session
                lasts up to seven days. Signing out ends the current session. Changes to passwords
                or connected accounts end active sessions across devices.
              </p>
              <p>
                This browser can remember your active team, time format and saved filters. Clear
                site data in your browser to remove local preferences. Clearing it also removes
                your sign-in cookie.
              </p>
            </>
          ),
        },
        {
          id: "choices",
          title: "Retention and your choices",
          body: (
            <>
              <p>
                We keep account records while the account is active and use team history to
                maintain schedules, conversations and feedback. Shared records can remain after
                you leave. Moderation cases can retain team names and incident details after a
                team is deleted. Copies can also remain in service logs and backups.
              </p>
              <p>
                Use <Link href="/profile">Profile</Link> to correct your details or disconnect a
                provider. Manage weekly hours in <Link href="/dashboard">Schedule</Link>. Team
                managers can change what a team shares in its competitive profile.
              </p>
              <p>
                Account deletion is currently available through the authenticated account API (
                <code>DELETE /profile</code>). It requires a current password or fresh Google
                confirmation for Google-only accounts. Transfer administration or delete any team
                that depends on you as its only admin first.
              </p>
            </>
          ),
        },
      ]}
    />
  );
}
