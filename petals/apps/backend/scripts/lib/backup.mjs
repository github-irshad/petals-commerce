/* Shared by db-backup.mjs and db-restore-check.mjs (#51). See docs/backups.md. */
import { spawn } from "node:child_process"
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { createReadStream, createWriteStream } from "node:fs"
import { open, stat } from "node:fs/promises"
import { createInterface } from "node:readline"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { S3Client } from "@aws-sdk/client-s3"

const MAGIC = Buffer.from("SBMBAK1\n")
const IV = 12
const TAG = 16

export function need(name) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set.`)
  return value
}

export function backupKey() {
  const value = need("BACKUP_ENCRYPTION_KEY")
  const key = Buffer.from(value, "base64")
  if (key.length !== 32) throw new Error("BACKUP_ENCRYPTION_KEY must be 32 random bytes in base64: openssl rand -base64 32")
  if (value === process.env.SELLER_DATA_KEY) throw new Error("BACKUP_ENCRYPTION_KEY must not be the same as SELLER_DATA_KEY.")
  return key
}

export function storage() {
  return {
    bucket: need("BACKUP_STORAGE_BUCKET"),
    client: new S3Client({
      endpoint: need("BACKUP_STORAGE_ENDPOINT"),
      region: process.env.BACKUP_STORAGE_REGION || "auto",
      forcePathStyle: process.env.BACKUP_STORAGE_FORCE_PATH_STYLE === "true",
      credentials: { accessKeyId: need("BACKUP_STORAGE_ACCESS_KEY_ID"), secretAccessKey: need("BACKUP_STORAGE_SECRET_ACCESS_KEY") },
    }),
  }
}

/** Uploads and downloads give up after 15 minutes. */
export const timeout = () => ({ abortSignal: AbortSignal.timeout(15 * 60 * 1000) })

/** AES-256-GCM, streamed: magic, IV, ciphertext, tag. The stored name is authenticated too, so one backup can't be passed off as another. */
export async function encryptTo(file, source, key, name) {
  const iv = randomBytes(IV)
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(name))
  await pipeline(
    source,
    cipher,
    async function* (parts) {
      yield Buffer.concat([MAGIC, iv])
      yield* parts
      yield cipher.getAuthTag()
    },
    createWriteStream(file, { mode: 0o600 })
  )
}

/** Fails if the file was changed or renamed, or the key is wrong; use `out` only after this resolves. */
export async function decryptTo(file, out, key, name) {
  const { size } = await stat(file)
  const start = MAGIC.length + IV
  if (size <= start + TAG) throw new Error("The backup file is too short.")
  const head = Buffer.alloc(start)
  const tag = Buffer.alloc(TAG)
  const handle = await open(file)
  try {
    await handle.read(head, 0, start, 0)
    await handle.read(tag, 0, TAG, size - TAG)
  } finally {
    await handle.close()
  }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Not a backup file made by db-backup.")
  const decipher = createDecipheriv("aes-256-gcm", key, head.subarray(MAGIC.length)).setAAD(Buffer.from(name)).setAuthTag(tag)
  try {
    await pipeline(createReadStream(file, { start, end: size - TAG - 1 }), decipher, createWriteStream(out, { mode: 0o600 }))
  } catch (e) {
    if (/authenticate/.test(e.message)) throw new Error("The backup was changed or renamed, or BACKUP_ENCRYPTION_KEY is not the key it was made with.")
    throw e
  }
}

const LOCAL = ["localhost", "127.0.0.1", "[::1]"]
const SSL_PARAMS = { sslrootcert: "PGSSLROOTCERT", sslcert: "PGSSLCERT", sslkey: "PGSSLKEY" }

/** TLS settings of DATABASE_URL for the Postgres tools. Another machine is always reached over TLS unless the URL itself says sslmode=disable. */
function tls(url) {
  const env = {}
  for (const [name, value] of url.searchParams) {
    if (SSL_PARAMS[name]) env[SSL_PARAMS[name]] = value
    else if (name.startsWith("ssl") && name !== "ssl" && name !== "sslmode") throw new Error(`DATABASE_URL: ${name} is not supported by the backup scripts.`)
  }
  const mode = url.searchParams.get("sslmode")
  if (mode) env.PGSSLMODE = mode === "prefer" || mode === "allow" ? "require" : mode
  else if (!LOCAL.includes(url.hostname) || url.searchParams.get("ssl") === "true") env.PGSSLMODE = "require"
  return env
}

/**
 * Runs a Postgres tool, with the password in the environment rather than in
 * the command line. BACKUP_PG_CONTAINER runs it inside that Docker container,
 * so its version always matches the server's.
 */
export function pg(tool, args, { database, stdin } = {}) {
  const url = new URL(need("DATABASE_URL"))
  const container = process.env.BACKUP_PG_CONTAINER
  const env = {
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: database ?? decodeURIComponent(url.pathname.slice(1)),
    PGHOST: container ? "127.0.0.1" : url.hostname,
    PGPORT: container ? "5432" : url.port || "5432",
    // Inside the container it is a loopback connection.
    ...(container ? {} : tls(url)),
  }
  const [command, full] = container ? ["docker", ["exec", "-i", ...Object.keys(env).flatMap((k) => ["-e", k]), container, tool, ...args]] : [tool, args]
  const child = spawn(command, full, { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] })
  let errors = ""
  child.stderr.on("data", (d) => (errors = (errors + d).slice(-4000)))
  const done = new Promise((resolve, reject) => {
    child.on("error", reject)
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${tool} failed: ${errors.trim() || `exit ${code}`}`))))
  })
  done.catch(() => {}) // awaited by the caller; never an unhandled rejection meanwhile
  child.stdin.on("error", () => {}) // the exit code tells what went wrong
  if (stdin) stdin.pipe(child.stdin)
  return { stdin: child.stdin, stdout: child.stdout, done }
}

/** One line per table: "schema.table rows". */
export const COUNT_ROWS = `select format('%I.%I', schemaname, tablename) || ' ' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', schemaname, tablename), false, true, '')))[1]::text from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by 1;`

export const parseCounts = (lines) => Object.fromEntries(lines.filter(Boolean).map((l) => [l.slice(0, l.lastIndexOf(" ")), Number(l.slice(l.lastIndexOf(" ") + 1))]))

export async function query(sql, database) {
  const { stdout, done } = pg("psql", ["-XAt", "-v", "ON_ERROR_STOP=1"], { database, stdin: Readable.from([sql]) })
  const lines = []
  for await (const line of createInterface({ input: stdout })) lines.push(line)
  await done
  return lines
}

/**
 * Holds one database snapshot open, so the row counts and the dump describe
 * the same moment even while orders come in.
 */
export async function withSnapshot(work) {
  const session = pg("psql", ["-XAtq", "-v", "ON_ERROR_STOP=1"])
  const lines = createInterface({ input: session.stdout })[Symbol.asyncIterator]()
  const next = async () => {
    const { value, done } = await lines.next()
    if (done) {
      await session.done
      throw new Error("The database session ended early.")
    }
    return value
  }
  try {
    session.stdin.write("begin isolation level repeatable read read only;\nselect pg_export_snapshot();\n")
    const snapshot = await next()
    session.stdin.write(`${COUNT_ROWS}\nselect 'end';\n`)
    const rows = []
    for (let line = await next(); line !== "end"; line = await next()) rows.push(line)
    return await work(snapshot, parseCounts(rows))
  } finally {
    session.stdin.end("rollback;\n")
    await session.done.catch(() => {})
  }
}
