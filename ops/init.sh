#!/usr/bin/env bash
# Run once as the Linux account that receives release archives.
set -euo pipefail
umask 077
stage=${1:-}
origin=${2:-}
port=${3:-8080}
[[ $stage =~ ^(production|staging)$ && $origin =~ ^https://[A-Za-z0-9.-]+$ && $port =~ ^[1-9][0-9]{3,4}$ && $port -lt 65536 ]] ||
  { echo 'Usage: bash init.sh staging|production https://hostname [port]' >&2; exit 2; }
root="$HOME/axiom/$stage"
mkdir -p "$root"/{releases,backups}
command -v openssl >/dev/null
command -v crontab >/dev/null
[[ ! -e "$root/.env" ]] || { echo "Already initialized. Existing secrets were preserved." >&2; exit 1; }
cp "$(dirname "$0")/maintenance.sh" "$root/maintenance.sh"
set -C
cat > "$root/.env" <<EOF
PUBLIC_ORIGIN=$origin
AXIOM_OPERATOR_NAME=
AXIOM_SUPPORT_EMAIL=
HTTP_PORT=$port
DB_PASSWORD=$(openssl rand -hex 32)
DB_APP_PASSWORD=$(openssl rand -hex 32)
JWT_SECRET=$(openssl rand -hex 48)
EVENT_TOKEN=$(openssl rand -hex 32)
DISCORD_WEBHOOK_KEY=$(openssl rand -base64 32)
GOOGLE_CLIENT_ID=
STEAM_LOGIN_ENABLED=false
AUTH_CALLBACK_BASE_URL=
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
RIOT_CLIENT_ID=
RIOT_CLIENT_SECRET=
BATTLENET_CLIENT_ID=
BATTLENET_CLIENT_SECRET=
MODERATOR_ACCOUNT_IDS=
EOF
# Add only this environment's jobs. Preserve existing crontab entries.
if ! jobs=$(LC_ALL=C crontab -l 2>&1); then
  [[ $jobs == *"no crontab for"* ]] || { echo "Could not read crontab. Existing jobs were preserved." >&2; exit 1; }
  jobs=""
fi
{
  if [[ -n "$jobs" ]]; then printf '%s\n' "$jobs"; fi
  echo "*/5 * * * * bash \"\$HOME/axiom/$stage/maintenance.sh\" monitor"
  echo "17 3 * * * bash \"\$HOME/axiom/$stage/maintenance.sh\" backup"
} | crontab -
echo "Created $root/.env. Store a secure copy separately before the first release."
