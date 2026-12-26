#!/usr/bin/env bash
#
# Tries deploy.sh for real on this computer, with its own containers, data and made-up secrets: first
# set-up, deploy, a second release, a broken one that must be taken back, rollback, and a backup that
# restores. Tests the last commit, not uncommitted changes. Needs only Docker and Git.
#
#   deploy/test.sh            about 6 minutes the first time, 2 after that
#   deploy/test.sh --keep     leave it running to look around
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
export DEPLOY_HOME DEPLOY_EXTRA_COMPOSE=$PWD/deploy/test.compose.yml
DEPLOY_HOME=$(mktemp -d)
PROJECT=petals-deploy-test
LOG=$DEPLOY_HOME/log.txt
hex() { openssl rand -hex 32; }

finish() {
  local code=$?
  [ $code = 0 ] || tail -80 "$LOG"
  if [ "${KEEP:-}" = 1 ]; then
    echo "Left running: DEPLOY_HOME=$DEPLOY_HOME deploy/deploy.sh status"
  else
    docker compose -p "$PROJECT" down --volumes --timeout 5 >/dev/null 2>&1 || true
    # Their layers stay in the build cache, so the next run is still quick.
    docker image ls --format '{{.Repository}}:{{.Tag}}' | grep "^$PROJECT-" | xargs docker image rm >/dev/null 2>&1 || true
  fi
  exit $code
}
[ "${1:-}" != --keep ] || KEEP=1
trap finish EXIT

if docker volume inspect "${PROJECT}_pgdata" >/dev/null 2>&1; then
  echo "A test environment was left running. Stop it first: docker compose -p $PROJECT down --volumes"
  trap - EXIT
  exit 1
fi

proxy=$(hex)
storage=$(hex)
cat >"$DEPLOY_HOME/compose.env" <<EOF
COMPOSE_PROJECT_NAME=$PROJECT
POSTGRES_USER=petals
POSTGRES_DB=petals
POSTGRES_PASSWORD=$(hex)
TEST_STORAGE_USER=storage
TEST_STORAGE_PASSWORD=$storage
EOF
cat >"$DEPLOY_HOME/backend.env" <<EOF
STORE_CORS=https://shop.example.com
ADMIN_CORS=https://api.example.com
AUTH_CORS=https://api.example.com,https://shop.example.com
STOREFRONT_URL=https://shop.example.com/in
SELLER_CENTRE_URL=https://shop.example.com/in/seller
JWT_SECRET=$(hex)
COOKIE_SECRET=$(hex)
AUTH_MFA_ENCRYPTION_KEY=$(hex)
OTP_HASH_SECRET=$(hex)
STOREFRONT_PROXY_SECRET=$proxy
SELLER_DATA_KEY=$(openssl rand -base64 32)
ADMIN_MFA_REQUIRED=true
MEDIA_STORAGE_DRIVER=s3
MEDIA_STORAGE_ENDPOINT=http://storage:9000
MEDIA_STORAGE_PUBLIC_URL=https://media.example.com
MEDIA_STORAGE_BUCKET=media
MEDIA_STORAGE_ACCESS_KEY_ID=storage
MEDIA_STORAGE_SECRET_ACCESS_KEY=$storage
MEDIA_STORAGE_FORCE_PATH_STYLE=true
PRIVATE_STORAGE_DRIVER=s3
PRIVATE_STORAGE_ENDPOINT=http://storage:9000
PRIVATE_STORAGE_BUCKET=private
PRIVATE_STORAGE_ACCESS_KEY_ID=storage
PRIVATE_STORAGE_SECRET_ACCESS_KEY=$storage
PRIVATE_STORAGE_FORCE_PATH_STYLE=true
EOF
cat >"$DEPLOY_HOME/backup.env" <<EOF
BACKUP_STORAGE_ENDPOINT=http://storage:9000
BACKUP_STORAGE_BUCKET=backups
BACKUP_STORAGE_ACCESS_KEY_ID=storage
BACKUP_STORAGE_SECRET_ACCESS_KEY=$storage
BACKUP_STORAGE_FORCE_PATH_STYLE=true
BACKUP_ENCRYPTION_KEY=$(openssl rand -base64 32)
EOF
sed -e 's#^NEXT_PUBLIC_BASE_URL=.*#NEXT_PUBLIC_BASE_URL=https://shop.example.com#' \
  -e "s#^STOREFRONT_PROXY_SECRET=.*#STOREFRONT_PROXY_SECRET=$proxy#" deploy/env/shop.env.template >"$DEPLOY_HOME/shop.env"

# Runs one step and checks how it ended.
step() {
  local name=$1 want=$2 code=0 from=$SECONDS
  shift 2
  echo "### $name" >>"$LOG"
  "$@" >>"$LOG" 2>&1 || code=$?
  [ $code = "$want" ] || { echo "FAIL  $name: ended with $code, not $want"; exit 1; }
  echo "ok    $name ($((SECONDS - from)) s)"
}
running() { [ "$(cat "$DEPLOY_HOME/state/current")" = "$1" ] || { echo "FAIL  $(cat "$DEPLOY_HOME/state/current") is running, not $1"; exit 1; }; }
tag() { git rev-parse "$1" | cut -c1-12; }
commit() { git -c user.name=test -c user.email=test@example.com commit-tree "$1" -p HEAD -m "$2"; }
# The last commit with one line put at the top of a file, without touching your branch or files.
changed() {
  local index=$DEPLOY_HOME/index blob
  blob=$({ echo "$2"; git show "HEAD:$1"; } | git hash-object -w --stdin)
  GIT_INDEX_FILE=$index git read-tree HEAD
  GIT_INDEX_FILE=$index git update-index --cacheinfo "100644,$blob,$1"
  commit "$(GIT_INDEX_FILE=$index git write-tree)" "$2"
}

one=$(git rev-parse HEAD)
two=$(changed docs/deploy.md "second release")
broken=$(changed petals/apps/backend/scripts/smoke.mjs 'throw new Error("broken on purpose")')

# There is no storage yet on the very first run, but nothing to back up either.
step "first deploy prepares the database and asks for the shop's key" 3 deploy/deploy.sh deploy "$one"
key=$(grep -o 'pk_[0-9a-f]*' "$LOG" | tail -1)
[ -n "$key" ] || { echo "FAIL  no key printed"; exit 1; }
sed -i.bak "s/^NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=.*/NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=$key/" "$DEPLOY_HOME/shop.env"
docker compose -p "$PROJECT" --project-directory "$DEPLOY_HOME" --env-file "$DEPLOY_HOME/compose.env" -f "$DEPLOY_HOME/state/$(tag "$one").compose.yml" -f "$DEPLOY_EXTRA_COMPOSE" up -d storage >>"$LOG" 2>&1
step "deploy" 0 deploy/deploy.sh deploy "$one"
running "$(tag "$one")"
step "second release, after a backup" 0 deploy/deploy.sh deploy "$two"
running "$(tag "$two")"
step "a broken release is taken back" 1 deploy/deploy.sh deploy "$broken"
running "$(tag "$two")"
step "rollback" 0 deploy/deploy.sh rollback
running "$(tag "$one")"
step "the newest backup restores" 0 deploy/deploy.sh restore-check
echo "All good."
