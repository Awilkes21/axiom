#!/usr/bin/env bash
# Lives in ~/axiom/<environment>/releases/<release>/ops/. All calls share one
# Compose project and the same database volume for that environment.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")/.." && pwd -P)
root=$(cd "$here/../.." && pwd -P)
stage=${root##*/}
[[ $stage == staging || $stage == production ]] || exit 2
cd "$root"
[[ -f .env ]] || { echo "Missing host .env" >&2; exit 1; }
port=$(sed -n 's/^HTTP_PORT=//p' .env)
[[ $port =~ ^[0-9]{4,5}$ ]] || exit 2

# Do not inherit app credentials from a login shell.
unset AXIOM_OPERATOR_NAME AXIOM_SUPPORT_EMAIL
unset STEAM_LOGIN_ENABLED AUTH_CALLBACK_BASE_URL DISCORD_CLIENT_ID DISCORD_CLIENT_SECRET RIOT_CLIENT_ID RIOT_CLIENT_SECRET BATTLENET_CLIENT_ID BATTLENET_CLIENT_SECRET
unset GOOGLE_CLIENT_ID DB_PASSWORD DB_APP_PASSWORD JWT_SECRET EVENT_TOKEN DISCORD_WEBHOOK_KEY MODERATOR_ACCOUNT_IDS PUBLIC_ORIGIN HTTP_PORT
mkdir .deploy-lock || { echo "Another operation holds .deploy-lock" >&2; exit 1; }
trap 'rmdir .deploy-lock' EXIT
current=$(cat current 2>/dev/null || true)
release=${here##*/}
dc() {
  local version=$1
  shift
  [[ $version =~ ^[a-z0-9-]+$ && -f releases/$version/docker-compose.release.yml ]] || return 1
  RELEASE="$version" docker compose -p "axiom-$stage" --env-file "$root/.env" \
    -f "releases/$version/docker-compose.release.yml" "$@"
}
backup() {
  mkdir -p backups
  local path
  path="backups/$(date -u +%Y%m%dT%H%M%SZ)-$1.dump"
  dc "$1" exec -T db pg_dump -Fc -U axiom axiom > "$path.partial"
  dc "$1" exec -T db pg_restore --list < "$path.partial" >/dev/null
  mv "$path.partial" "$path"
  echo "Verified backup $path"
  find backups -type f -name '*.dump' -mtime +14 -delete
}
activate() {
  # Nginx resolves upstream container addresses at startup. Recreate it last.
  dc "$1" up --no-deps --pull never -d --force-recreate --wait --wait-timeout 120 \
    backend frontend websocket || return 1
  dc "$1" up --no-deps --pull never -d --force-recreate --wait --wait-timeout 60 nginx || return 1
  bash "releases/$1/ops/smoke.sh" "http://127.0.0.1:$port" "$1"
}
record() {
  printf '%s\n' "$2" > "$1.next"
  mv "$1.next" "$1"
}
case "${1:-}" in
  backup) backup "$current"; exit ;;
  monitor)
    # Report only counts, release IDs and sanitized API error metadata.
    bash "releases/$current/ops/smoke.sh" "http://127.0.0.1:$port" "$current"
    errors=$(dc "$current" logs --no-log-prefix --since 5m nginx 2>&1 |
      awk '/"status":5[0-9][0-9],/{n++} END{print n+0}')
    if ((errors)); then
      echo "$current: $errors HTTP 5xx responses in the last 5 minutes" >&2
      dc "$current" logs --no-log-prefix --since 5m backend 2>&1 |
        awk '/"message":"HTTP request failed"/' | tail -n 20 >&2
      exit 1
    fi
    exit ;;
  rollback)
    release=$(cat previous)
    [[ -n $release && $release != "$current" ]] || exit 2
    backup "$current" ;;
  deploy)
    [[ $release != "$current" ]] || { echo "Already running $release"; exit 0; }
    dc "$release" up -d --wait --wait-timeout 90 db
    backup "$release"
    # On SQL failure Postgres aborts the transaction. The old application is
    # still serving. Deployments never run seed or demo commands.
    dc "$release" run --rm --no-deps migrate ;;
  *) echo "Expected deploy, rollback, backup or monitor" >&2; exit 2 ;;
esac

if ! activate "$release"; then
  echo "Release failed verification" >&2
  if [[ -n $current ]]; then
    echo "Returning to $current without overwriting live data" >&2
    activate "$current" || { echo "Rollback failed. Operator intervention required." >&2; exit 2; }
  else
    dc "$release" stop nginx frontend backend websocket
  fi
  exit 1
fi
if [[ -n $current ]]; then record previous "$current"; fi
record current "$release"
echo "Running $release"
