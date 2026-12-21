# Release runbook

## What runs

| Event | After the checks pass |
| --- | --- |
| Pull request, merge queue or feature branch | Verification only |
| Push to `MVP` with `STAGING_ENABLED=true` | Release to staging |
| Push to `main` with `PRODUCTION_ENABLED=true` | Wait for the production environment reviewer, then release |
| Run CI manually | Default to verification. Choose deploy or rollback on the matching branch for an enabled environment. |

The remote branch is uppercase `MVP`. Lowercase `mvp` runs checks only. The build job packages the exact tested application and proxy images. GitHub retains the release archive for three days. The deploy job checks that the branch still points to the tested commit. Staging and production have separate credentials, Compose projects, databases and release locks. A deployment briefly interrupts traffic while containers restart.

## Prepare a host

Use a dedicated Linux x86-64 server per environment with Docker Engine, Docker Compose v2 supporting `up --wait`, Bash, curl, OpenSSL, tar, cron and logger. Use a dedicated SSH account with Docker access. Protect that account like a server administrator. Allow SSH from the deployment runner and public HTTPS to a TLS reverse proxy. Only the loopback Nginx port is published by Compose.

On the host, from the repository, run the corresponding command once as the deployment user.

```sh
bash ops/init.sh staging https://staging.example.com 8081
# On the production server
bash ops/init.sh production https://app.example.com 8080
```

The initializer creates `~/axiom/<environment>/.env`, generates separate database, JWT, realtime and Discord secrets, and schedules monitoring and backups in the user's crontab. Store an encrypted copy of the file separately. Keep the Discord encryption key stable. Set `MODERATOR_ACCOUNT_IDS` only for approved platform moderators. Use URL-safe database passwords. For an existing database, migrate credentials and data explicitly before enabling releases.

Terminate TLS at the host or load balancer. Forward all requests, including WebSocket upgrades, to the loopback port. An example Caddy configuration for production follows.

```
app.example.com {
  reverse_proxy 127.0.0.1:8080
}
```

## Configure GitHub

1. In **Settings → Environments**, restrict `staging` to the branch `MVP` and `production` to `main`. Require a reviewer on production, disable administrator bypass, and select the release owner. A solo owner can review their own deployment. Enable prevention of self-review when an independent reviewer is available.
2. For each environment, add secrets `DEPLOY_TARGET` (user@hostname on SSH port 22), `SSH_PRIVATE_KEY` (a dedicated noninteractive key) and `SSH_KNOWN_HOSTS` (a host-key entry verified out of band). Install only the matching public key on that host. Keep runtime credentials on the server.
3. Under **Settings → Secrets and variables → Actions → Variables**, set `STAGING_ENABLED` to `true`. Run CI on `MVP` and verify staging. Enable `PRODUCTION_ENABLED` only after the approval rules, restore process and staging smoke test are verified. These flags are repository variables because the build job has no environment access.
4. Set repository variables `STAGING_URL` and `PRODUCTION_URL` to the public HTTPS origins without trailing slashes once each host is live. They appear in workflow logs. [Availability](../.github/workflows/monitor.yml) checks configured origins twice per hour from the default branch and on manual dispatch. Subscribe operators to failed Actions runs. The lightweight smoke test uses the login page, Nginx, database-backed API readiness and the Socket.IO handshake.

## Monitoring and recovery

Run these commands from the target environment directory on its host.

```sh
cd ~/axiom/production
version=$(cat current)
bash "releases/$version/ops/release.sh" monitor
bash "releases/$version/ops/release.sh" backup
```

- Every five minutes, cron checks the live release and counts Nginx 5xx responses. API error logs include the request ID returned in `X-Request-Id`, release, route template, status and latency. Maintenance failures go to syslog under `axiom-staging` or `axiom-production` and stderr. Configure log forwarding or cron mail on the host for alerts. Inspect application output with `docker logs --since 15m axiom-production-backend-1`.
- Before migrations, before manual rollback and daily at 03:17 server time, PostgreSQL writes a custom-format dump to `backups/`. The script checks its archive catalog before marking it complete. Local retention is 14 days. Replicate backups to encrypted off-host storage separately. CI performs a real restore in a second disposable database.
- The first migration run adopts existing schemas by replaying the existing idempotent scripts. Test adoption on a restored copy first. The runner records checksums in `schema_migrations` and rejects edits, reordered files and missing history. Append transaction-safe SQL files. Use backward-compatible changes so the previous application can still serve the upgraded database. Delay destructive changes until the rollback window has closed.
- A failed migration rolls back the SQL transaction. A failed startup or health check reactivates the previous application images. On a first deployment with no previous version, the application stops and the database stays up. Keep images and release directories for both `current` and `previous`. Monitor disk usage and prune older releases only after verification.
- To revert a healthy release, run **CI → Run workflow → rollback** on the matching branch. On production the same approval applies. For emergency host access, run `bash "releases/$(cat current)/ops/release.sh" rollback` from the environment directory. Application rollback leaves database records intact. If SSH disconnects, check container state, `current`, and active operations before clearing a stale `.deploy-lock`.
- For database recovery, stop writes, preserve the current database and restore a selected archive into a fresh database. Verify the restored application and the recovery point before switching traffic. Never overwrite live data automatically.

Example restore drill using a new database on the production PostgreSQL container, with `DUMP` set to the selected archive path.

```sh
set -eu
db=axiom-production-db-1
target="restore_$(date +%s)"
docker exec "$db" createdb -U axiom "$target"
docker exec -i "$db" pg_restore -U axiom -d "$target" --exit-on-error < "$DUMP"
docker exec "$db" psql -U axiom -d "$target" -c 'select count(*) from scrims'
```
