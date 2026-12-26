# Deploying and going back

How a release gets onto the server, what is checked, and what to do when it goes wrong (#55). The files are in `deploy/`; everything runs in Docker, so the server needs only Docker (with Compose 2.24 or newer) and Git.

## What happens on a deploy

`deploy/deploy.sh deploy <commit, branch or tag>`:

1. Builds two images from exactly what is committed, named after the commit: `<project>-backend` (server, worker and jobs) and `<project>-shop`.
2. Makes an encrypted database backup ([backups.md](backups.md)). No backup, no deploy.
3. Runs the migrations with the new code while the old release keeps serving. That works because migrations only add things.
4. Starts the new release and waits until every part is healthy. Visitors may notice a few seconds without an answer.
5. Runs the smoke tests (`petals/apps/backend/scripts/smoke.mjs`): backend, worker, database, admin, home page, shop page, a product page, seller sign-in, and that search engines are kept out or let in as set. They only read.
6. If 4 or 5 fails, puts the previous release back and ends with an error.

The running and the previous release's images stay on the machine; older ones are removed.

## Commands

Run on the server, with `DEPLOY_HOME` set to the environment's folder (`/opt/petals/staging` when not set).

| Command | What it does |
|---|---|
| `deploy/deploy.sh deploy v1.4.0` | Deploys a tag, branch or commit (`git fetch --tags` first) |
| `deploy/deploy.sh rollback` | Puts the previous release back, usually within a minute. The database stays as it is |
| `deploy/deploy.sh status` | Which release runs, which one it can go back to, and which one failed |
| `deploy/deploy.sh backup`, `restore-check` | A backup now; restore the newest one on the side and compare it |

**Staging deploys itself.** Every 2 minutes a timer looks at `develop` on GitHub (`deploy.sh auto`) and deploys a new commit. A commit that failed or was rolled back isn't tried again until there is a newer one, or you deploy it by hand.

**Production is deployed by hand**, with a tag: leave `DEPLOY_REF` empty there.

**Staging and production don't share a machine.** Whatever is merged to `develop` runs on the staging machine by itself, with Docker's full rights there, so it could read anything else on it, production's customer data and keys included. Oracle's free A1 allowance can be split into two VMs. If they must share one, give each its own Unix user with its own rootless Docker, and neither may read the other's folder.

The timer uses the copy of `deploy.sh` in `/opt/petals/repo`, not the one in the new commit. It also stops when a commit changes `deploy/compose.yml`, which decides what containers may reach on the machine. After a change to `deploy/`, look at it and run `git pull` there.

The server fetches from GitHub; GitHub never reaches the server. This repository is public, so a self-hosted GitHub runner on the server would let a stranger's pull request run code there. Don't add one.

## First set-up

1. Make a user `petals` that may use Docker, and clone this repository to `/opt/petals/repo` as that user. Being allowed to use Docker is as good as being root: keep that login to SSH keys only.
2. Make `/opt/petals/staging`, readable only by `petals` (`chmod 700`). Copy each file of `deploy/env/` into it without `.template` and fill it in.
3. `deploy/deploy.sh deploy origin/develop`. With no shop key yet, it prepares the database, prints the key and stops. Put the key in `shop.env` and run it again.
4. Make an admin login:

   ```bash
   docker exec -it petals-staging-server-1 medusa user -e you@example.com -p '<password>'
   ```

5. In Cloudflare, make a tunnel. Send the shop's address to `http://shop:8000` and the backend's to `http://server:9000`, put its token in `compose.env` with `COMPOSE_PROFILES=tunnel`, and deploy again. Put the backend's address behind Cloudflare Access, except `/hooks/*`, which payment providers call.
6. Copy `deploy/systemd/*` to `/etc/systemd/system/`, then:

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now petals-deploy@staging.timer petals-backup@staging.timer
   ```

Production is set up the same way on its own machine, in `/opt/petals/production`, with its own passwords, keys, buckets and tunnel. Only turn on its backup timer.

Changed a value in one of the `.env` files? Deploy the running release again.

## When it goes wrong

- **The deploy stopped before "Starting".** Nothing changed for visitors. Read the message, fix it, deploy again.
- **The release was taken back.** The logs of what failed are printed above that line. On staging: `journalctl -u petals-deploy@staging`.
- **It passed the checks but something is broken.** `deploy/deploy.sh rollback`, then fix it in a new commit.
- **A bad migration damaged data.** Going back doesn't undo that. Follow *Real recovery* in [backups.md](backups.md) with the backup made just before the deploy.
- **Nothing starts.** `docker ps -a`, then `docker logs <name>`. A backend that says "Unsafe settings, not starting" names the value to fix.

## Trying it without a server

`deploy/test.sh` does all of this on your own computer with throwaway data: first set-up, a second release, a broken one that is taken back, a rollback, and a backup that restores. CI runs it when a pull request changes the deploy files, an image or the packages.
