/*
 * Encrypted database backup to object storage (#51): npm run db:backup
 * Run it daily from the server's scheduler; it exits 1 when anything fails.
 * Settings and the restore steps: docs/backups.md.
 */
import { createReadStream } from "node:fs"
import { mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3"
import { backupKey, encryptTo, pg, storage, timeout, withSnapshot } from "./lib/backup.mjs"

async function main() {
  const started = Date.now()
  const key = backupKey()
  const { client, bucket } = storage()
  const dir = await mkdtemp(join(tmpdir(), "db-backup-"))
  const file = join(dir, "dump.enc")
  try {
    const tables = await withSnapshot(async (snapshot, counts) => {
      const dump = pg("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--snapshot=${snapshot}`])
      await encryptTo(file, dump.stdout, key)
      await dump.done
      return counts
    })
    const { size } = await stat(file)
    const at = new Date().toISOString()
    const name = `db/${at.slice(0, 10)}/${at.replace(/[:.]/g, "-")}`
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: `${name}.dump.enc`, Body: createReadStream(file), ContentLength: size }), timeout())
    const stored = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: `${name}.dump.enc` }), timeout())
    if (stored.ContentLength !== size) throw new Error("The stored backup has a different size.")
    // Written last: a backup without its .json didn't finish.
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: `${name}.json`, Body: JSON.stringify({ at, size, tables }), ContentType: "application/json" }), timeout())
    console.log(`Backup stored: ${name}.dump.enc (${Object.keys(tables).length} tables, ${(size / 1e6).toFixed(1)} MB, ${((Date.now() - started) / 1000).toFixed(1)} s).`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((e) => {
  console.error(`Backup FAILED: ${e.message}`)
  process.exit(1)
})
