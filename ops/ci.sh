#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Never point tests at a developer or deployment database.
unset AXIOM_OPERATOR_NAME AXIOM_SUPPORT_EMAIL
unset STEAM_LOGIN_ENABLED AUTH_CALLBACK_BASE_URL DISCORD_CLIENT_ID DISCORD_CLIENT_SECRET RIOT_CLIENT_ID RIOT_CLIENT_SECRET BATTLENET_CLIENT_ID BATTLENET_CLIENT_SECRET
unset GOOGLE_CLIENT_ID DB_PASSWORD DB_APP_PASSWORD JWT_SECRET DISCORD_WEBHOOK_KEY MODERATOR_ACCOUNT_IDS EVENT_TOKEN PUBLIC_ORIGIN
export RELEASE=${RELEASE:-ci}
export HTTP_PORT=${CI_HTTP_PORT:-18080}
export COMPOSE_PARALLEL_LIMIT=3
project="axiom-ci-${GITHUB_RUN_ID:-$$}"
dc() {
  docker compose -p "$project" --env-file ops/ci.env -f docker-compose.release.yml \
    -f docker-compose.ci.yml --profile tests "$@"
}
cleanup() {
  if [[ $? != 0 ]]; then dc ps -a || true; dc logs --tail=60 || true; fi
  dc down --volumes --remove-orphans
}
trap cleanup EXIT
dc build
dc run --rm --no-deps quality
dc run --rm --no-deps websocket-tests npm test
dc run --rm --no-deps api-tests npm test -- --silent
dc up -d --wait --wait-timeout 90 db
dc run --rm --no-deps migrate
dc run --rm --no-deps migrate npm run seed
dc run --rm --no-deps migrate
dc run --rm --no-deps api-tests npm run test:practice

# Actually restore the archive in an isolated CI database and check its schema.
dc exec -T db createdb -U axiom restore_check
dc exec -T db pg_dump -U axiom -Fc axiom |
  dc exec -T db pg_restore -U axiom --exit-on-error -d restore_check
dc exec -T db psql -U axiom -d restore_check -v ON_ERROR_STOP=1 \
  -c "SELECT filename FROM schema_migrations ORDER BY filename DESC LIMIT 1" \
  -c "SELECT count(*) FROM titles"
dc up -d --wait --wait-timeout 120 nginx
bash ops/smoke.sh "http://127.0.0.1:$HTTP_PORT" "$RELEASE"
dc run --rm --no-deps websocket-tests node --test integration/release.mjs
