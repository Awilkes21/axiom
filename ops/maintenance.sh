#!/usr/bin/env bash
# Cron runs this copy from the deployment root, independent of release changes.
set -euo pipefail
cd "$(dirname "$0")"
[[ -s current ]] || exit 0
version=$(cat current)
[[ "$version" =~ ^[a-z0-9-]+$ ]] || exit 1
task=${1:?Expected monitor or backup}
[[ $task == monitor || $task == backup ]] || exit 2
# A release includes its own backup and readiness checks.
[[ ! -d .deploy-lock ]] || exit 0
if ! output=$(bash "releases/$version/ops/release.sh" "$task" 2>&1); then
  printf '%s\n' "$output" >&2
  logger -p user.err -t "axiom-${PWD##*/}" -- "$task failed on $version"
  exit 1
fi
