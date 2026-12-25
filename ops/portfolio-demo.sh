#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

config=.cache/portfolio-demo.env
mkdir -p .cache
if [[ ! -f $config ]]; then
  origin=${PORTFOLIO_ORIGIN:-http://localhost:18081}
  port=${PORTFOLIO_PORT:-18081}
  [[ $origin =~ ^(https://[A-Za-z0-9.-]+|http://(localhost|127\.0\.0\.1):[0-9]+)$ ]]
  [[ $port =~ ^[0-9]{4,5}$ ]]
  (
    set -C
    cat > "$config" <<EOF
RELEASE=portfolio
PUBLIC_ORIGIN=$origin
HTTP_PORT=$port
DB_PASSWORD=$(openssl rand -hex 32)
DB_APP_PASSWORD=$(openssl rand -hex 32)
JWT_SECRET=$(openssl rand -hex 48)
EVENT_TOKEN=$(openssl rand -hex 32)
EOF
  )
fi

unset RELEASE PUBLIC_ORIGIN HTTP_PORT DB_PASSWORD DB_APP_PASSWORD JWT_SECRET EVENT_TOKEN
export COMPOSE_PARALLEL_LIMIT=3
compose() {
  docker compose --project-name axiom-portfolio --env-file "$config" \
    -f docker-compose.release.yml -f docker-compose.portfolio.yml "$@"
}
case "${1:-up}" in
  up)
    compose --profile portfolio-data build
    compose up -d --wait --wait-timeout 90 db
    compose run --rm --no-deps portfolio-data
    compose up -d --wait --wait-timeout 120 nginx
    compose ps
    ;;
  refresh)
    compose run --rm --no-deps portfolio-data
    ;;
  stop)
    compose stop
    ;;
  *)
    echo "Use up, refresh or stop." >&2
    exit 2
    ;;
esac
