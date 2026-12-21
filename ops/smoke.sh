#!/usr/bin/env bash
set -euo pipefail
origin=${1:?Expected http(s) origin}
release=${2:-}
read_url() {
  curl --fail --silent --show-error --max-time 10 "$origin$1"
}
read_url /health >/dev/null
homepage=$(read_url /login)
[[ "$homepage" == *"Axiom"* ]] || { echo "Login page missing" >&2; exit 1; }
ready=$(read_url /api/ready)
[[ "$ready" == *'"status":"ready"'* ]] || { echo "Database unavailable" >&2; exit 1; }
if [[ -n "$release" && "$ready" != *"\"release\":\"$release\""* ]]; then
  echo "Unexpected release" >&2
  exit 1
fi
handshake=$(read_url '/ws/socket.io/?EIO=4&transport=polling')
[[ "$handshake" == '0{"sid":'* ]] || { echo "Socket.IO handshake failed" >&2; exit 1; }
echo "Frontend, database-backed API and Socket.IO ready"
