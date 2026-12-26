# Database backups and recovery

Scripts are in `petals/apps/backend/scripts/` (#51). On the server, `deploy/deploy.sh backup` and `restore-check` run them ([deploy.md](deploy.md)). Run the commands from `petals/apps/backend`. Settings are the `BACKUP_*` variables in `.env.template`.

| Command | What it does |
|---|---|
| `npm run db:backup` | Dumps the database, encrypts it (AES-256-GCM) and stores it in the backup bucket as `db/<day>/<time>.dump.enc`, with an encrypted `.manifest.enc` beside it listing the rows in each table |
| `npm run db:restore-check` | Restores the newest backup into a new database, compares every table's row count, then drops that database. The live database isn't touched |
| `npm run db:restore-check -- <name> --keep` | The same for the backup you name, and keeps the restored database |

Both exit with 1 when anything fails: a wrong key, a changed or renamed file, a missing row, or a newest backup older than `BACKUP_MAX_AGE_HOURS`.

Without `BACKUP_PG_CONTAINER`, a database on another machine is always reached over TLS. Add `sslmode=verify-full&sslrootcert=...` to `DATABASE_URL` to check its certificate too.

## On the server

1. Make a private bucket only for backups. Give it a lifecycle rule that deletes files after 35 days, and its own access key.
2. Run `db:backup` every night and `db:restore-check` after it. Alert on a non-zero exit.
3. Keep `BACKUP_ENCRYPTION_KEY` **and** `SELLER_DATA_KEY` in a password manager outside the server. Without the first, no backup can be read. Without the second, GSTINs, PANs, bank accounts and private files in a restored database can't be read.

A backup holds personal data, including people who deleted their account since. The 35-day rule is what removes it.

**Not covered:** files in object storage (product photos, seller documents, invoices). Turn on versioning or a copy for those buckets separately. Valkey isn't backed up: it holds sessions, rate-limit counters and queues.

## Real recovery

Everything ordered after the backup was made is missing from it. With nightly backups that can be up to a day.

1. Stop the backend server and worker, so nothing writes to the old database.
2. If the database server is gone, start a new Postgres 17 and point `DATABASE_URL` at it (an empty database is enough for this step).
3. Restore the backup you want: `npm run db:restore-check -- db/<day>/<time> --keep`. It prints the new database's name.
4. Set `DATABASE_URL` to that database. Keep the old one until everything is checked.
5. Run `npx medusa db:migrate` if the code is newer than the backup, then start the backend and open `/health`, the shop, one order and one seller's bank details in admin.
6. Compare Razorpay's payments since the backup's time with the orders. Payments with no order must be refunded or entered again.
7. Point `BACKUP_*` runs at the new database and take a new backup.

## Last check

26 Dec 2026, local database: 222 tables and 2,313 rows matched; restored in about 2 seconds. A wrong key, a changed file, a renamed file and an old backup were each refused. Repeat on staging with the real bucket before launch.
