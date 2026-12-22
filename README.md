# Axiom

Axiom is a web application for esports logistics. Teams can manage rosters, schedule scrims, browse scrim requests, and receive realtime updates.

[![Build Status](https://github.com/Awilkes21/axiom/actions/workflows/ci.yml/badge.svg)](https://github.com/Awilkes21/axiom/actions/workflows/ci.yml)

## Services

- `frontend`: Next.js app at `http://localhost:3001`
- `backend`: Express API at `http://localhost:4000`
- `websocket`: WebSocket server at `ws://localhost:5000`
- `websocket` internal health and event service at `http://websocket:5001` on the Compose network
- `nginx`: reverse proxy at `http://localhost:8080` and `https://localhost:8443`
- `db`: Postgres database at `localhost:5432`

## Environment Setup

Copy the example env files before running Docker:

```sh
cp db/.env.example db/.env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
cp websocket/.env.example websocket/.env
```

PowerShell equivalent:

```powershell
Copy-Item db/.env.example db/.env
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
Copy-Item websocket/.env.example websocket/.env
```

For local Docker, the example values are enough to boot the stack. At minimum, confirm these values:

- `db/.env`: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`
- `backend/.env`: `DB_URL`, `JWT_SECRET`, `FRONTEND_ORIGIN`, `WEBSOCKET_EVENTS_URL`
- `frontend/.env`: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`
- `websocket/.env`: `WS_PORT`, `WS_HEALTH_PORT`, `MEMBERSHIPS_URL`, `FRONTEND_ORIGIN`

Local Compose binds published ports to loopback and supplies a shared development event token. For separate processes, set matching random values for `WS_EVENTS_TOKEN` and `WEBSOCKET_EVENTS_TOKEN`, point `MEMBERSHIPS_URL` to the API's internal `/teams` endpoint, and keep the publisher port private. A blank or short development JWT secret signs everyone out on restart.

## Public site

The homepage uses [Alena Darmel’s multiplayer gaming photograph](https://www.pexels.com/photo/person-using-black-computer-keyboard-7862586/). See the [photo credit and commercial license record](docs/homepage-photo.md).

Signed-in team and game selectors support [optional game icons](docs/game-icons.md). Clean builds use game abbreviations. The local preview installer and publisher source records are documented separately from the homepage artwork.

[Home](http://localhost:3001/), [Support](http://localhost:3001/support), [Privacy](http://localhost:3001/privacy) and [Terms](http://localhost:3001/terms) are available without signing in. Home uses the public game catalog and an illustrative practice schedule. The signed-in Games directory is at `/games`.

Set `AXIOM_OPERATOR_NAME` and `AXIOM_SUPPORT_EMAIL` in `frontend/.env` for local development or in the release host’s private `.env`, then restart the frontend or recreate its container. These values are public. Blank fields are omitted. Without an email address the support page provides self-service help and a database readiness check. Scrim reports still use the in-app moderation queue.

Before publishing, confirm the operator, monitored contact, retention periods, service providers and applicable privacy and contract requirements. Review the draft terms and privacy policy in `frontend/src/app` and update the revision date in `frontend/src/components/public-guide.tsx` when they change.

## Access and sign-in

Run migrations before upgrading. Existing users sign in again once after this upgrade. New passwords require at least 15 characters and must fit within bcrypt's 72-byte limit. Existing passwords still work.

- Browser clients send credentials and `X-Axiom-Client: web`. Sign-in and registration set an HttpOnly cookie. The API checks the exact web origin on cookie writes. Native API clients can still use the bearer token returned without the web header. Each session lasts up to seven days.
- `POST /auth/logout` revokes the calling session. Include `currentPassword` in `PATCH /profile` for email or password changes and in `DELETE /profile`. Credential changes revoke every session.
- Registration and sign-in share limits of 90 requests per network address and 10 failed attempts per normalized email per 15 minutes. Profile changes allow 10 failures per account over the same interval. These counters are local to each API process.

| Access | Responsibilities |
| --- | --- |
| Team member | See team availability, set personal availability, use team messages and view the team schedule |
| Manager or admin | Search by display name or full email, invite regular members, manage scheduling and Discord, submit reviews and reports |
| Admin | Manage elevated roles, transfer administration and delete the team |
| Platform moderator | Review reports outside their own teams, independent of team roles |

Both `POST /teams/:teamId/invitations` and the legacy `POST /teams/:teamId/members` return a pending invitation. Only the recipient can accept it. Removing the inviter's authority cancels outstanding invitations that require that authority. Roster and player search responses omit email addresses. Public team rosters remain visible to signed-in users.

Read the [release access checklist](ops/README.md#access-checklist) before deploying.

## Connected accounts

Players can sign in with a connected Google, Discord, Steam, Riot Games or Battle.net account. Open **Profile → Connected accounts** to manage links. Email and password access remains available. See the [provider setup and Riot application draft](docs/connected-accounts.md) for callback URLs, configuration and verification.

## Google sign-in

Google sign-in is optional. When `GOOGLE_CLIENT_ID` is empty, Axiom hides the button and skips loading Google's browser script. Password sign-in remains available.

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), configure branding and the audience for your project. Add test users if the app is in testing. Create an OAuth client of type **Web application** using [Google’s setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
2. Under **Authorized JavaScript origins**, register the exact origin players visit. For local development include `http://localhost` and `http://localhost:3001`. For a proxy, use its origin, including a nondefault port. Keep staging and production on separate clients. The popup returns the ID token to a JavaScript callback, so this flow needs only the client ID. Leave the client secret out of Axiom.
3. Set `GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com` in `backend/.env` for local Compose or the host environment file for a release. Match `FRONTEND_ORIGIN` to the browser origin. Local Compose sets it from `LOCAL_ORIGIN`. Apply migrations through 036 and restart the API. For local Docker, use the following commands from the repository root.

```sh
docker compose run --rm --build backend npm run migrate
docker compose up -d --build --renew-anon-volumes backend frontend nginx
```

Check **Continue with Google** on both sign-in and registration. A first sign-in creates an account with no public display name. Players can choose one in Profile. Axiom issues its own session, retains the Google subject identifier, account email and any supported photo reference, and discards the credential. [Google’s ID-token verification guidance](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) explains why identity follows the subject identifier even if the email changes.

- **Existing player** — Sign in with the Axiom password, open **Profile → Connected accounts → Connect Google**, enter the current password and choose the Google account with the same email. Matching emails alone never merge accounts.
- **Google-only player** — Use **Profile → Add a password** and confirm with the connected Google account before changing email or disconnecting Google. API account deletion also accepts a fresh Google confirmation for Google-only accounts.
- **Disconnect** — Use **Profile → Connected accounts → Disconnect Google** and confirm the Axiom password. Connecting, disconnecting and changing credentials end current sessions on every device.

Before disabling Google sign-in or changing provider settings, ensure Google-only players have an alternative way to sign in. CI verifies signed fixtures with a local test certificate. Check the actual popup and origin registration on staging with a Google test user.

## Recruitment and player discovery

**Teams → Find a team** lists openings posted by admins and managers of public teams. Each team has one editable opening. Players can apply with a private message even without publishing a profile. Closing an opening or making the team private ends pending applications. Invitations already sent remain separate.

**Teams → Find players** shows players looking for a team. Each player can publish a separate profile per game. Unchecking **List me in Find players** takes that profile off the board while keeping it visible to signed-in users via a profile link. Remove the profile to unpublish it. Roles and competitive levels accept free text, with position suggestions from the game catalog. The schedule is a written preference with a time zone. It never imports private availability.

**Teams → Applications** tracks outgoing applications and shows managers an inbox per team. A manager can decline a request or invite someone as a player, substitute or coach. The player joins only by accepting the existing roster invitation. The opt-in demo seed adds profiles, openings and a pending Daybreak application once.

## Player pictures and team logos

Players use **Profile**. Admins and managers use **Team settings → General**. The browser accepts JPEG, PNG and WebP files up to 8 MB and 32 megapixels. A linked Google or Discord sign-in can provide a private photo reference. Existing users may need to sign in again to refresh it. Importing requests a preview. Only saving the crop publishes a copy. Unlinking clears the reference and leaves the saved picture in place.

Run the usual migrations before starting the new API. No additional service, volume, credentials or AWS account is required. The browser sends a cropped square. The API limits uploads to 1 MiB and 16 megapixels, decodes and re-encodes the image, and stores one 72 px thumbnail and one 320 px portrait in WebP. The original is discarded. PostgreSQL stores at most 288 KiB of encoded data per owner. Existing database backups include the pictures. Replacement rotates the version and deletion of an owner cascades to their picture.

The authenticated client batches version lookups for up to 100 owners. Image requests use the session cookie, so keep the frontend and API on the same site, preferably behind the existing `/api` proxy. Both lookup and retrieval check the viewer’s access, including for cached versions. The upload limit and concurrent processing cap are per API process. Monitor database size, backup time and image read traffic as usage grows.

### Moving to object storage later

The API uses `app.locals.pictures` with `lookup`, `read`, `replace` and `remove` in `backend/src/services/picture-store.js`. To adopt S3, keep the PostgreSQL owner, version and permission checks. Add a storage location to the schema, allow migrated byte columns to be null, and implement the adapter with private objects keyed by version and size. Upload both sizes before switching the active version. Backfill and verify old rows with a database read fallback, include objects in backup and restore checks, then retire the byte columns. Queue obsolete versions for cleanup on replacement, removal and cascading deletes. The client keeps the same authenticated URLs.

## Discord notifications

Team admins and managers can connect two optional incoming webhooks in **Teams → Team settings → Discord**. Use a regular Discord text channel for the team schedule and a different private channel for manager alerts. Follow [Discord’s webhook guide](https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks) to create each webhook. Paste its URL in Axiom, choose notifications, and select **Connect channel**. **Manage → Send test** posts a message to the saved destination. Axiom can check the channel ID, but only the Discord server administrator can verify who can read it.

- Run the backend migrations, including `031_discord.sql`. Generate a stable secret once with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`.
- Set `DISCORD_WEBHOOK_KEY` in the backend environment (Compose reads `backend/.env`). Keep the same secret on all API instances and across restarts. Store it separately from the database. Losing or replacing it requires reconnecting webhooks. Delivery stays off without a valid key.
- Restart the backend. The API runs the queue worker and needs outbound HTTPS access to `discord.com`. Set `FRONTEND_ORIGIN` to the public HTTPS app origin to include links to the relevant practice or activity queue. Local HTTP previews omit links.
- The worker checks every 15 seconds. It retries transient failures, pauses invalid destinations, and skips stale bookings. Reminders have a five-minute catch-up window. Delivery can repeat if the worker loses a Discord acknowledgment. Disconnecting clears pending deliveries. Revoke the webhook in Discord if its URL is exposed.
- For offline verification, run `npm run test:practice` in `backend` with `TEST_DATABASE_URL` pointing to a disposable migrated database. The Discord tests stub the network.

## Practice insights

Apply `040_team_insights.sql` and refresh the runtime role grants during upgrade. **Teams → Insights** is available to coaches, managers and admins. Managers and admins can also log practice from **Find scrims → My activity → History**.

- Each participating team can enter, edit or remove one private log after a confirmed booking ends. No game account or match history is used. A booking alone never adds practice minutes or a result. Notes alone and sessions marked as not played do not count as played.
- Compare eight local calendar weeks or six calendar months. Select an opponent or format to filter the chart and practice log. Win rate divides wins by wins, draws and losses. Placement averages are separate. A lobby counts once in the totals and appears under each opponent.
- Cancellations count only for confirmed bookings canceled after tracking began, once the scheduled end has passed. Older cancellations cannot be separated from withdrawn invites. Historical cancellation rates may be understated.
- The next 14 days show open blocks with enough available players, including subs, on days without confirmed practice. Return opponents need compatible formats and shared availability. Strong reviews require at least three independent public votes and 75% positive responses on each measure. Managers choose whether to send an invitation or post an opening.
- The opt-in demo seeds private examples for Daybreak once. Re-running the seed preserves subsequent log edits.

## Scheduling reliability

Migration `041_team_reliability.sql` starts first-response tracking and records commitments for upcoming confirmed bookings. Refresh the runtime grants during upgrade. Earlier decisions, cancellations and elapsed bookings are excluded. No action is inferred from edits, scores, messages or reviews.

Signed-in users can compare public teams under **Competitive profile** and **Find scrims**. Private teams retain member-only profiles. Each 90-day rate requires five qualifying events across three opponents. Individual bookings are excluded from these aggregates.

- Reply rate covers incoming invitations and applications with at least one hour of notice. The first eligible request per sender per UTC day counts. Accepting, declining or countering records the first reply. Pending requests count as unanswered once the scheduled start passes. Withdrawals and automatic declines without a reply are excluded. Median time requires replies to three distinct opponents.
- Team cancellations count confirmed commitments the team itself canceled or left, divided by those cancellations plus ended confirmed bookings. A date counts once its scheduled end passes. Opponent cancellations are excluded. Rejoining the same lobby restores the commitment. The private Insights cancellation rate still covers disruptions by either side.

## Scrim reviews and reports

The **opponent rating** is the share of positive answers across all three review questions multiplied by five, rounded to one decimal place. It uses the same independent, public votes as the breakdown. The review count accompanies the rating on profiles, in discovery and in Insights. Scheduling reliability, team strength and private results are separate.

After applying `032_feedback.sql`, team managers and admins can open **Find scrims → My activity → History → Ended bookings**. Feedback is available after a confirmed booking's scheduled end. The booking verifies participation on the schedule. It does not prove attendance. Each eligible opponent in a multi-team lobby is listed separately. Managers who belong to both sides cannot submit or read that pair’s feedback.

- **Team review** records willingness to scrim again, punctuality and communication. Managers can edit or remove a review. Notes stay within the reviewing team’s management. Profiles and discovery show only aggregate answers after three distinct opponents with distinct authors contribute. The most recent reviewed scrim per opponent counts, with one vote per author. Review summaries never identify the opponents.
- **Report an issue** files a private case once per opponent per booking. The submitting team’s managers can follow status under **History → Team reports**. Reports are separate from review totals, rankings and Discord. They never trigger automatic penalties.
- **Moderation** requires a server operator to set `MODERATOR_ACCOUNT_IDS` to a comma-separated list of trusted account IDs and restart the API. Leave it empty to grant nobody access. Reports still queue while no moderators are configured. Use **Profile → Report queue** to review cases, then resolve or dismiss with an internal decision. Moderators cannot handle reports they submitted or cases involving either of their teams. The queue retains case details and team names after team deletion.
- `npm run seed:demo` in the backend includes past practices and example reviews for the demo Daybreak roster. Use a separate demo database.

## Run Locally With Docker

Build and start everything:

```sh
docker compose up --build
```

Run in the background:

```sh
docker compose up -d --build
```

Run migrations and seed data:

```sh
docker compose run --rm backend npm run migrate
docker compose run --rm backend npm run seed
```

For a populated calendar, marketplace, inbox, and team directory, run the optional [demo seed](#practice-data-for-local-testing) after migrations.

View logs:

```sh
docker compose logs -f
docker compose logs -f backend
docker compose logs -f frontend
docker compose logs -f websocket
```

Stop services:

```sh
docker compose down
```

Reset the database volume:

```sh
docker compose down -v
```

## Scheduling in 1.2.1

Run `docker compose run --rm backend npm run migrate` before starting the updated API. Migrations 024–030 retain existing bookings and availability. Migration 030 preserves each application attempt, including the opening’s terms at submission. For older applications it uses the last known terms. Earlier withdrawals and declines overwritten by reapplication cannot be reconstructed. Older invitations and openings stay independent because their original series membership was never recorded.

- **Team settings** lets managers choose a game format and optionally override the number of players needed per team. Clear the size to follow the format again. Changes apply to future bookings. Each invitation and opening keeps its original format.
- **Practice lineup** assigns players, substitutes and staff independently of permissions. The creator of a one-player team starts in the lineup.
- **Profile → Local time** lets you switch between the default 12-hour clock and 24-hour time. This preference is saved per account in the current browser. Dates and times follow the device’s time zone, including when traveling. The home time zone on your profile is for reference.
- **My availability → Weekly hours** saves a recurring schedule in your browser’s time zone. Copy a week, then mark half hours available or unavailable. **This week** saves exceptions. **Clear** leaves a time unanswered. **Use weekly hours** removes that week’s exceptions.
- [Schedule → Best times](http://localhost:3001/dashboard?view=best) ranks blocks with the same players available throughout and finds matching openings. A single unavailable half hour rules out a player for the block. A partial reply counts as incomplete. Substitutes can cover missing starters.
- **Team → Competitive profile** lets managers set level, league, region, servers, languages, additional formats and practice goals. Availability sharing starts off. Scrim history is private to members of the participating teams. Public profiles never list past bookings. Upcoming confirmed bookings between public teams are visible to signed-in players until the scheduled start. Migration `042_private_scrim_history.sql` removes the previous sharing setting without deleting any bookings.
- **Find scrims → Recommended** ranks unbooked openings in supported formats. Full-block availability carries the most weight. A shared server, a nearby level in the same title, region, language, favorites and previous practice together also help. Overlapping invitations reduce the score. Open an item to see its reasons.
- **Browse → Teams** lists public opponents in the same game. A manager can star partners for the team. Choose a shared block to prefill a direct invitation, or post a lobby for a multi-team format. The next 14 days of overlap use your team's format, exclude confirmed bookings and keep each player's answers private.
- **Browse → Filters** narrows openings and teams by region, server, level and format. **Save filters** remembers those choices, favorites and availability filters for this account, team and game in this browser. Search text and specific dates are temporary. **Clear** resets the current view. **Forget filters** removes the saved settings.
- **My activity** groups direct invitations, applications and offers by who needs to reply. Managers can propose a new start, duration or format. A counteroffer replaces the previous version and resets approvals. Offers expire at the earlier of the original or proposed start. Declining or withdrawing leaves the original terms in place.
- **Counteroffer** and **Manage series** check the same players across each proposed block. Expand the lineup to see who can cover it. Availability is guidance, while confirmed scheduling conflicts prevent booking. The reply queue displays the remaining time and each offer’s local deadline.
- **Sent → Withdraw application** closes the request and its attached offer. **Withdraw offer** alone keeps the underlying application active. Only the applicant’s managers can withdraw an application.
- **History** keeps past decisions, expired invitations and completed sessions for managers. **Ended bookings → Rematch** opens an invitation with the previous opponent and duration, using the team's current format. It suggests a shared time when available. Review the invitation before sending. Multi-team formats use a new lobby opening.
- **Find scrims → Browse → Full lineup** checks the next 14 days against each opening’s lineup size. Choose a date for a later window.
- **New scrim → Repeat** creates up to eight weekly invitations or openings at the same local start time. Organizers can use **Manage series** on the schedule or in **My activity → My postings** to reschedule or cancel one date or all upcoming dates. A conflict with a confirmed booking rolls back the whole change. For changes to confirmed practice, the original booking holds until all participating teams approve the same terms. The final approval rechecks conflicts and moves the dates together. Pending applications to a changed opening are withdrawn.
- Use direct invitations for two teams. For larger lobbies, post an opening. Each accepted team gets the booking on its calendar. The listing closes when full and reopens if a visiting team leaves.

### Adding a title

Use a UTF-8 PostgreSQL database. The catalog supplies title names, optional playing positions, and any number of named formats. Set `titles.competitive_levels` to a text array ordered from lowest to highest for a custom ladder. Only levels within the same title are compared. For example, the following SQL adds a game with two modes. No application build is needed. Refresh the browser after changing the catalog.

```sql
BEGIN;
INSERT INTO titles (name, short_name, positions)
VALUES ('Relay Circuit', 'RC', ARRAY['pilot', 'navigator']);

INSERT INTO title_formats (title_id, name, lineup_size, team_count, duration_minutes, is_default)
SELECT t.id, f.* FROM titles t CROSS JOIN (VALUES
  ('Duel', 1, 2, 15, true),
  ('Squad relay', 3, 4, 45, false)
) AS f(name, lineup_size, team_count, duration_minutes, is_default)
WHERE t.name = 'Relay Circuit';
COMMIT;
```

The database generates a stable URL slug and supports titles without Latin letters. The first format by ID is used when no default is marked. Titles without a format use the number of roster starters (minimum one), two teams, and 120 minutes. Use positive lineup sizes, at least two teams and durations from 1 to 1440 minutes. The calendar uses half-hour starts. A partial final half hour still needs player coverage.

Run `npm --prefix backend run test:practice` with `TEST_DATABASE_URL` set to a migrated, disposable UTF-8 database. The main integration test rolls back its fixtures. The race test commits isolated fixtures so two HTTP requests can reach the same booking lock on independent connections, then removes its own test teams and accounts. The suite covers the catalog, daylight saving time, response overrides, permissions, lobby membership, stale edits, conflicting series changes, profile privacy, matching, counteroffers and multi-team approvals. Run `node --test frontend/tests/*.test.mjs` for scheduling and ranking tests.

## Practice data for local testing

Run this against a **local development database only** after migrations. The demo creates accounts with a shared password and works with or without the original seed.

```sh
docker compose run --rm backend npm run seed:demo
```

Outside Docker, set `DB_URL` in your shell to point to local Postgres and run `npm --prefix backend run seed:demo` from the repo root.

[Sign in](http://localhost:3001/login) with the password `practice-room` for any account below.

| Email | What to try |
| --- | --- |
| `avery@axiom.test` | Start with Daybreak in Valorant. Check the schedule, compare availability, review applicants, or switch to any of the other five games. |
| `blair@axiom.test` | Manage Lantern and five other opponents. Accept a request from Daybreak or reply in Messages. |
| `jade@axiom.test` | Manage Daybreak as a manager. |
| `ren@axiom.test` | Check the coach’s view of Daybreak. |
| `kit@axiom.test` | Edit individual availability as a player and review an invitation to another team. |
| `skye@axiom.test` | Check the substitute’s view of Daybreak. |
| `scout@axiom.test` | Start without a team, then accept a player invitation from Daybreak. |

To try both sides of a booking, open Avery and Blair in separate browser profiles. As Avery, open **Find scrims → My activity → Sent** and find a pending request to Lantern. As Blair, open **My activity → Needs reply** and counter Daybreak’s request with a shorter duration. Review the revised terms as Avery, approve them and check both schedules.

The seed adds 42 teams across six games, sample completed and expired sessions, and four weeks of practice starting today in US Eastern time. Run it again to extend the schedule through the next four weeks. It tracks generated teams and dates in `axiom_demo_seed`, leaves existing days and decisions intact, and stops if any demo email is already taken on first run. Use a fresh local database to replay the original scenarios.

## Rebuild And Restart

Rebuild one service:

```sh
docker compose build backend
docker compose up -d backend
```

Rebuild the full stack:

```sh
docker compose build
docker compose up -d
```

Restart without rebuilding:

```sh
docker compose restart
docker compose restart backend
```

Pull fresh images and recreate containers:

```sh
docker compose pull
docker compose up -d --build --remove-orphans
```

## Local Development Without Docker

Install dependencies for the app you are working on:

```sh
cd backend
npm install
npm run dev
```

```sh
cd frontend
npm install
npm run dev
```

```sh
cd websocket
npm install
npm run dev
```

When running outside Docker, point `backend/.env` at a reachable Postgres instance and use localhost URLs for frontend/backend/websocket env values.

## Tests And Verification

Run the schedule and practice tests from the project root with Node 22.18 or later.

```sh
node --test frontend/tests/schedule.test.mjs frontend/tests/practice.test.mjs
```

Run backend tests:

```sh
docker compose exec backend npm test
```

Or locally:

```sh
cd backend
npm test
```

Build the frontend:

```sh
cd frontend
npm run build
```

Check service health:

```sh
curl http://localhost:4000/health
docker compose exec websocket node -e "fetch('http://localhost:5001/health').then(r=>console.log(r.status))"
curl http://localhost:8080/health
curl -k https://localhost:8443/health
```

## Nginx Reverse Proxy

For local single-origin access set `LOCAL_ORIGIN` to the exact proxy origin in your shell before starting Compose, and set `NEXT_PUBLIC_API_URL=/api` and `NEXT_PUBLIC_WS_URL=/ws` in `frontend/.env`. Restart the services. The default origin is `http://localhost:3001`.

- Frontend: `http://localhost:8080` or `https://localhost:8443`
- Backend through proxy: `http://localhost:8080/api/health` or `https://localhost:8443/api/health`
- WebSocket through proxy: `ws://localhost:8080/ws` or `wss://localhost:8443/ws`

The Nginx container generates a local self-signed certificate on startup. Browsers and command-line clients will warn about it; this is expected for local development. Use `curl -k` when testing the HTTPS endpoint from the command line.

## CI and deployment

[GitHub Actions](.github/workflows/ci.yml) runs `build-and-test` on every branch push, pull request and merge queue entry. Branch protection on `main` should require the up-to-date GitHub Actions check named `build-and-test`, including for administrators.

Run the same checks locally with Docker Compose v2, Bash and curl.

```sh
bash ops/ci.sh
```

The script builds production images, lints, checks TypeScript, runs the test suites against disposable PostgreSQL, restores a backup and exercises the production proxy. It uses port 18080 by default. Set `CI_HTTP_PORT` to change it. No deployment secrets are needed.

For staging, production approval, backups, monitoring and recovery, follow the [release runbook](ops/README.md). The development Compose file and demo seed commands belong only in local development.
