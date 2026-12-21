#!/usr/bin/env bash
# GitHub Actions only. The host's app secrets never leave the host.
set -euo pipefail
umask 077
[[ $STAGE =~ ^(production|staging)$ && $RELEASE =~ ^[a-f0-9]{40}-[0-9]+-[0-9]+$ ]]
[[ $DEPLOY_TARGET =~ ^[a-z_][a-z0-9_-]*@[a-zA-Z0-9.-]+$ ]]
: "${SSH_PRIVATE_KEY:?Missing environment SSH key}" "${SSH_KNOWN_HOSTS:?Missing trusted SSH host key}"
dir=$(mktemp -d)
trap 'rm -f "$dir/key" "$dir/hosts"; rmdir "$dir"' EXIT
printf '%s\n' "$SSH_PRIVATE_KEY" > "$dir/key"
printf '%s\n' "$SSH_KNOWN_HOSTS" > "$dir/hosts"
unset SSH_PRIVATE_KEY SSH_KNOWN_HOSTS
remote() {
  ssh -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
    -o UserKnownHostsFile="$dir/hosts" -i "$dir/key" "$DEPLOY_TARGET" "$@"
}
root="axiom/$STAGE"
if [[ ${OPERATION:-} == rollback ]]; then
  remote "set -eu; cd $root; bash releases/\$(cat current)/ops/release.sh rollback"
  exit
fi
remote "set -eu; umask 077; cd $root; test -f .env; mkdir releases/$RELEASE; cd releases/$RELEASE; tar -xf -; docker image load -i images.tar.gz; rm images.tar.gz; bash ops/release.sh deploy" < release.tar
