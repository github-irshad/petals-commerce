/*
 * Proves a backup can be restored (#51): npm run db:restore-check [-- <name>] [--keep]
 * Restores the newest backup (or the one named) into a new database, compares
 * every table's row count with the backup's own list, then drops that
 * database. The live database is never touched. Exits 1 on any difference.
 * With --keep the restored database stays: that is the first step of a real
 * recovery (docs/backups.md).
 */
import { createReadStream, createWriteStream } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pipeline } from "node:stream/promises"
import { GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3"
import { backupKey, COUNT_ROWS, decryptTo, parseCounts, pg, query, storage, timeout } from "./lib/backup.mjs"

async function newest(client, bucket) {
  let last = null
  let token
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: "db/", ContinuationToken: token }), timeout())
    // Names start with the date and time, so the last one is the newest.
    for (const o of page.Contents ?? []) if (o.Key.endsWith(".json") && (!last || o.Key > last)) last = o.Key
    token = page.NextContinuationToken
  } while (token)
  if (!last) throw new Error("No finished backup found.")
  return last.replace(/\.json$/, "")
}

const args = process.argv.slice(2)
const keep = args.includes("--keep")
const chosen = args.find((a) => !a.startsWith("--"))

async function main() {
  const key = backupKey()
  const { client, bucket } = storage()
  const name = chosen?.replace(/\.(dump\.enc|json)$/, "") ?? (await newest(client, bucket))
  const get = (suffix) => client.send(new GetObjectCommand({ Bucket: bucket, Key: `${name}${suffix}` }), timeout())
  const manifest = JSON.parse(await (await get(".json")).Body.transformToString())
  const maxAge = Number(process.env.BACKUP_MAX_AGE_HOURS || 26)
  const ageHours = (Date.now() - new Date(manifest.at).getTime()) / 3_600_000
  if (!chosen && ageHours > maxAge) throw new Error(`The newest backup is ${ageHours.toFixed(0)} hours old (limit ${maxAge}).`)

  const dir = await mkdtemp(join(tmpdir(), "db-restore-"))
  const database = `restore_check_${Date.now()}`
  let drop = false
  try {
    const started = Date.now()
    await pipeline((await get(".dump.enc")).Body, createWriteStream(join(dir, "dump.enc"), { mode: 0o600 }))
    await decryptTo(join(dir, "dump.enc"), join(dir, "dump"), key)
    await query(`create database ${database};`)
    drop = true
    const restore = pg("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", `--dbname=${database}`], { database, stdin: createReadStream(join(dir, "dump")) })
    restore.stdout.resume()
    await restore.done
    const seconds = ((Date.now() - started) / 1000).toFixed(1)

    const restored = parseCounts(await query(COUNT_ROWS, database))
    const wrong = Array.from(new Set([...Object.keys(manifest.tables), ...Object.keys(restored)])).filter((t) => manifest.tables[t] !== restored[t])
    if (wrong.length) throw new Error(`Row counts differ: ${wrong.map((t) => `${t} (backup ${manifest.tables[t]}, restored ${restored[t]})`).join(", ")}`)
    const rows = Object.values(restored).reduce((a, b) => a + b, 0)
    console.log(`Restore check passed: ${name} from ${manifest.at}, ${Object.keys(restored).length} tables and ${rows} rows match, restored in ${seconds} s.`)
    if (keep) {
      drop = false
      console.log(`Kept as database "${database}".`)
    }
  } finally {
    if (drop) await query(`drop database ${database};`)
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((e) => {
  console.error(`Restore check FAILED: ${e.message}`)
  process.exit(1)
})
