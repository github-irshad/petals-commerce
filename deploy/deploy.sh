#!/usr/bin/env bash
#
# Puts a release on this machine, or takes it back (#55). How it all fits together: docs/deploy.md.
#
#   deploy/deploy.sh deploy <commit, branch or tag>
#   deploy/deploy.sh rollback          back to the release that ran before this one
#   deploy/deploy.sh status
#   deploy/deploy.sh backup            encrypted database backup now
#   deploy/deploy.sh restore-check     restore the newest backup on the side and compare it
#   deploy/deploy.sh auto              deploy DEPLOY_REF from GitHub if it is new (run by a timer)
#
# DEPLOY_HOME is the folder with this environment's settings: /opt/petals/staging unless set.
set -euo pipefail

HOME_DIR=${DEPLOY_HOME:-/opt/petals/staging}
REPO=${DEPLOY_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}
STATE=$HOME_DIR/state

say() { printf '\n== %s\n' "$*"; }
die() { printf 'STOPPED: %s\n' "$*" >&2; exit 1; }
# One value from a settings file, without running the file as a script.
setting() { sed -n "s/^$2=//p" "$HOME_DIR/$1" | tail -1 | tr -d '\r' | sed -e 's/^"\(.*\)"$/\1/'; }
state() { cat "$STATE/$1" 2>/dev/null || true; }
remember() { printf '%s\n' "$2" >"$STATE/$1"; }

[ -d "$HOME_DIR" ] || die "No folder $HOME_DIR. See docs/deploy.md, First set-up."
for file in compose.env backend.env backup.env shop.env; do
  [ -f "$HOME_DIR/$file" ] || die "$HOME_DIR/$file is missing. Copy it from deploy/env/."
done
mkdir -p "$STATE"
PROJECT=$(setting compose.env COMPOSE_PROJECT_NAME)
[ -n "$PROJECT" ] || die "COMPOSE_PROJECT_NAME is empty in compose.env."

# Each release keeps its own compose file, so going back also brings back how it was started.
compose() {
  local tag=$1
  shift
  local files=(-f "$STATE/$tag.compose.yml")
  [ -z "${DEPLOY_EXTRA_COMPOSE:-}" ] || files+=(-f "$DEPLOY_EXTRA_COMPOSE")
  IMAGE_TAG=$tag docker compose --project-directory "$HOME_DIR" --env-file "$HOME_DIR/compose.env" "${files[@]}" "$@"
}
job() { compose "$1" run --rm -T "$2" </dev/null; }
sql() { compose "$1" exec -T postgres psql -U "$(setting compose.env POSTGRES_USER)" -d "$(setting compose.env POSTGRES_DB)" -XAtc "$2" </dev/null; }

start() {
  compose "$1" up -d --wait --wait-timeout "${HEALTH_TIMEOUT:-240}" --remove-orphans && job "$1" smoke
}

one_at_a_time() {
  exec 9>"$STATE/lock"
  if command -v flock >/dev/null; then flock -n 9 || die "Another deploy is running."; fi
}

put_back() {
  local tag=$1 previous=$2
  compose "$tag" logs --tail 40 server worker shop || true
  [ -n "$previous" ] || die "Release $tag doesn't work, and there is no earlier one to go back to."
  say "Release $tag doesn't work: putting $previous back"
  start "$previous" || die "$previous doesn't start either. The site may be down: see docs/deploy.md, When it goes wrong."
  die "Release $tag was taken back. $previous is running."
}

# Images of older releases: only this environment's own, never the running or previous one.
clean_up() {
  local kind tag
  for kind in backend shop; do
    for tag in $(docker image ls "$PROJECT-$kind" --format '{{.Tag}}'); do
      case $tag in "$(state current)" | "$(state previous)") ;; *) docker image rm "$PROJECT-$kind:$tag" >/dev/null || true ;; esac
    done
  done
}

# Builds from exactly what is committed, whatever lies around in the folder.
build() {
  local sha=$1 image=$2 dockerfile=$3
  shift 3
  git -C "$REPO" archive "$sha" | docker build -q -t "$image" -f "$dockerfile" "$@" -
}

deploy() {
  local sha tag current key name args=()
  sha=$(git -C "$REPO" rev-parse --verify --quiet "$1^{commit}") || die "Unknown commit, branch or tag: $1"
  tag=${sha:0:12}
  current=$(state current)
  # Emptied again at the end. It stays when anything below fails, so the timer doesn't try it every few minutes.
  remember failed "$tag"

  say "Building $tag"
  git -C "$REPO" show "$sha:deploy/compose.yml" >"$STATE/$tag.compose.yml"
  build "$sha" "$PROJECT-backend:$tag" petals/apps/backend/Dockerfile
  key=$(setting shop.env NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY)
  if [ -n "$key" ]; then
    # Only public values go into the build; a secret here would stay in the image.
    for name in NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY NEXT_PUBLIC_MEDUSA_BACKEND_URL NEXT_PUBLIC_DEFAULT_REGION NEXT_PUBLIC_BASE_URL \
      NEXT_PUBLIC_TURNSTILE_SITE_KEY NEXT_PUBLIC_MEDIA_HOSTNAME SEARCH_INDEXING; do
      args+=(--build-arg "$name=$(setting shop.env "$name")")
    done
    build "$sha" "$PROJECT-shop:$tag" petals/apps/storefront/Dockerfile "${args[@]}"
  fi

  say "Database"
  compose "$tag" up -d --wait --wait-timeout 120 postgres valkey
  local tables
  tables=$(sql "$tag" "select count(*) from pg_tables where schemaname = 'public'") || die "The database doesn't answer. ${current:-No release} is still running."
  if [ "$tables" = 0 ]; then
    echo "Empty database, nothing to back up."
  else
    job "$tag" backup || die "No backup, so nothing was changed. ${current:-No release} is still running."
  fi
  job "$tag" migrate || die "The migration failed. ${current:-No release} is still running."

  if [ -z "$key" ]; then
    remember failed ""
    say "The database is ready. One thing left:"
    echo "Put this in $HOME_DIR/shop.env as NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY, then deploy again:"
    sql "$tag" "select token from api_key where type = 'publishable' and title = 'Selected by Mike storefront' and revoked_at is null and deleted_at is null"
    exit 3
  fi

  say "Starting $tag"
  start "$tag" || put_back "$tag" "$current"
  if [ "$tag" != "$current" ]; then
    remember previous "$current"
    remember current "$tag"
  fi
  remember failed ""
  clean_up
  say "$tag is running"
}

rollback() {
  local current previous
  current=$(state current)
  previous=$(state previous)
  [ -n "$previous" ] || die "There is no previous release on this machine."
  say "Going back from $current to $previous"
  # The database stays as it is: migrations only add, so the previous release still works with it.
  start "$previous" || die "$previous doesn't work. See docs/deploy.md, When it goes wrong."
  remember current "$previous"
  remember previous "$current"
  remember failed "$current" # so the timer doesn't put it straight back
  say "$previous is running"
}

auto() {
  local ref sha
  ref=$(setting compose.env DEPLOY_REF)
  [ -n "$ref" ] || die "DEPLOY_REF is empty in compose.env: this environment is deployed by hand."
  git -C "$REPO" fetch -q --prune origin
  sha=$(git -C "$REPO" rev-parse --verify --quiet "origin/$ref^{commit}") || die "No branch $ref on GitHub."
  case ${sha:0:12} in "$(state current)" | "$(state failed)") exit 0 ;; esac
  # This installed copy, never the one in the new commit: changes to it are taken over by hand.
  # The same for the compose file, which decides what containers may reach on this machine.
  git -C "$REPO" show "$sha:deploy/compose.yml" | cmp -s - "$REPO/deploy/compose.yml" ||
    die "deploy/compose.yml changed in ${sha:0:12}. Look at the change, then run git pull in $REPO."
  one_at_a_time
  deploy "$sha"
  docker builder prune -f --filter until=168h >/dev/null
}

current_release() {
  local tag
  tag=$(state current)
  [ -n "$tag" ] || die "Nothing is deployed yet."
  echo "$tag"
}

main() {
  local tag
  case ${1:-} in
    deploy) [ $# = 2 ] || die "Say what to deploy: deploy.sh deploy <commit, branch or tag>"; one_at_a_time; deploy "$2" ;;
    rollback) one_at_a_time; rollback ;;
    auto) auto ;;
    backup | restore-check) tag=$(current_release); job "$tag" "$1" ;;
    status)
      echo "running:  $(state current)"
      echo "previous: $(state previous)"
      echo "failed:   $(state failed)"
      tag=$(current_release)
      compose "$tag" ps
      ;;
    *) sed -n '3,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 2 ;;
  esac
}
main "$@"
