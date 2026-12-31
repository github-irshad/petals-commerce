#!/usr/bin/env node
/*
 * Browser tests (#66): builds the backend and the shop as they are deployed, starts both on their
 * own ports with their own database (petals_e2e, made new each time), and runs Playwright.
 *
 *   npm run test:e2e                      everything
 *   npm run test:e2e -- checkout          one file
 *   npm run test:e2e -- --headed          watch it
 *   npm run test:e2e -- --serve           start everything and leave it running; then, in a second
 *                                         window: npx playwright test -c e2e
 *
 * Needs Postgres and Mailpit (docker compose up -d). Postgres comes from E2E_POSTGRES_URL, or from
 * the backend's DATABASE_URL; only the database petals_e2e on that server is touched.
 */
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { connect } from "node:net"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const shopDir = join(here, "..")
const backendDir = join(shopDir, "..", "backend")
const load = createRequire(join(backendDir, "package.json"))
const { Client } = load("pg")
const logs = join(here, ".results", "logs")
mkdirSync(logs, { recursive: true })

const DB = "petals_e2e"
const SHOP = "http://localhost:8010"
const BACKEND = "http://localhost:9010"
// In development Medusa serves admin through Vite, not as built, so admin gets its own copy of the backend.
const ADMIN = "http://localhost:9012"
const PHOTOS = "http://localhost:9011"
const MAIL = process.env.E2E_MAIL_URL || "http://localhost:8025"

function postgresUrl() {
  if (process.env.E2E_POSTGRES_URL) return process.env.E2E_POSTGRES_URL
  const file = join(backendDir, ".env")
  const line = existsSync(file) && readFileSync(file, "utf8").match(/^DATABASE_URL=["']?([^"'\r\n]+)/m)
  if (!line) throw new Error("Set E2E_POSTGRES_URL, or DATABASE_URL in apps/backend/.env.")
  return line[1]
}
const server = new URL(postgresUrl())
// The test database is deleted on every run, so never do that anywhere but this computer.
if (!["localhost", "127.0.0.1"].includes(server.hostname)) throw new Error("The browser tests only run against a Postgres on this computer.")
const withDb = (name) => Object.assign(new URL(server), { pathname: `/${name}` }).toString()

const random = () => randomBytes(32).toString("base64")
const proxySecret = random()
const shared = {
  E2E_SHOP_URL: SHOP,
  E2E_BACKEND_URL: BACKEND,
  E2E_ADMIN_URL: ADMIN,
  E2E_MAIL_URL: MAIL,
  E2E_PASSWORD: randomBytes(12).toString("hex"),
  E2E_SELLER_EMAIL: "owner@e2e.test",
  E2E_ADMIN_EMAIL: "admin@e2e.test",
  E2E_PHOTO_URL: `${PHOTOS}/photo.webp`,
}
// Every value is set here, even to empty: what is left out would come from the developer's own .env.
const backendEnv = {
  ...process.env,
  ...shared,
  NODE_ENV: "development", // sign-in codes go to Mailpit only in development
  PORT: "9010",
  DATABASE_URL: withDb(DB),
  REDIS_URL: "",
  MEDUSA_WORKER_MODE: "shared",
  STORE_CORS: SHOP,
  ADMIN_CORS: ADMIN,
  AUTH_CORS: `${ADMIN},${SHOP}`,
  JWT_SECRET: random(),
  COOKIE_SECRET: random(),
  AUTH_MFA_ENCRYPTION_KEY: random(),
  ADMIN_MFA_REQUIRED: "false",
  OTP_HASH_SECRET: random(),
  OTP_PROVIDER: "dev",
  OTP_DEV_INBOX: "otp@e2e.test",
  SELLER_DATA_KEY: random(),
  STOREFRONT_PROXY_SECRET: proxySecret,
  PRIVATE_STORAGE_DRIVER: "memory",
  MEDIA_STORAGE_DRIVER: "local",
  SMTP_HOST: "localhost",
  SMTP_PORT: process.env.E2E_SMTP_PORT || "1025",
  SMTP_SECURE: "false",
  SMTP_USER: "",
  SMTP_PASS: "",
  NOTIFICATION_FROM_EMAIL: "Selected by Mike <shop@e2e.test>",
  STOREFRONT_URL: `${SHOP}/in`,
  SELLER_CENTRE_URL: `${SHOP}/in/seller`,
  TURNSTILE_SECRET_KEY: "",
  RAZORPAY_KEY_ID: "",
  INDEXNOW_KEY: "",
  MANUAL_PAYMENTS: "false",
  MEDUSA_DISABLE_TELEMETRY: "true",
}
const shopEnv = (key) => ({
  ...process.env,
  NODE_ENV: "production",
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_MEDUSA_BACKEND_URL: BACKEND,
  NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: key,
  NEXT_PUBLIC_BASE_URL: SHOP,
  NEXT_PUBLIC_DEFAULT_REGION: "in",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
  NEXT_PUBLIC_MEDIA_HOSTNAME: "",
  STOREFRONT_PROXY_SECRET: proxySecret,
  ALLOW_LOCAL_PHOTOS: "true",
  SEARCH_INDEXING: "off",
  INDEXNOW_KEY: "",
  CLIENT_IP_HEADER: "x-e2e-visitor",
})

const running = new Set()
/** Starts a program with its output in a log file; `done` settles when it ends. */
function start(name, args, cwd, env) {
  const child = spawn("npx", ["--no-install", ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true })
  const log = createWriteStream(join(logs, `${name}.log`))
  let tail = ""
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (log.write(d), (tail = (tail + d).slice(-4000))))
  running.add(child)
  const done = new Promise((resolve, reject) => {
    child.on("error", reject)
    child.on("exit", (code) => {
      running.delete(child)
      if (code === 0) resolve()
      else reject(new Error(`${name} failed (${code}); see e2e/.results/logs/${name}.log\n${tail}`))
    })
  })
  done.catch(() => {})
  return { done }
}
/** Only the programs started above, with whatever they started. */
function stopAll() {
  for (const child of running) {
    try {
      process.kill(-child.pid, "SIGTERM")
    } catch {}
  }
}
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => (stopAll(), process.exit(130)))

async function timed(name, work) {
  const from = Date.now()
  const r = await work()
  console.log(`${name}: ${Math.round((Date.now() - from) / 1000)} s`)
  return r
}
async function sql(db, ...queries) {
  const client = new Client({ connectionString: withDb(db) })
  await client.connect()
  try {
    let rows
    for (const q of queries) rows = (await client.query(q)).rows
    return rows
  } finally {
    await client.end()
  }
}
const portTaken = (port) =>
  new Promise((resolve) => {
    const s = connect(port, "localhost")
    s.on("connect", () => (s.destroy(), resolve(true)))
    s.on("error", () => resolve(false))
  })
async function ready(url, app) {
  let stopped
  app.done.then(() => (stopped = new Error(`${url} stopped`)), (e) => (stopped = e))
  for (let i = 0; i < 240; i++) {
    if (stopped) throw stopped
    const ok = await fetch(url, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false)
    if (ok) return
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`${url} didn't start in time.`)
}

async function main() {
  for (const url of [SHOP, BACKEND, ADMIN, PHOTOS]) {
    if (await portTaken(Number(new URL(url).port))) throw new Error(`Something already runs on ${url}. Stop it first.`)
  }
  await fetch(`${MAIL}/api/v1/info`, { signal: AbortSignal.timeout(5000) }).catch(() => {
    throw new Error(`Mailpit isn't running on ${MAIL} (docker compose up -d).`)
  })

  // Stands in for photo storage: one full-size photo.
  const photo = await load("sharp")({ create: { width: 2000, height: 2500, channels: 3, background: "#b98" } }).webp().toBuffer()
  const photos = createServer((_req, res) => res.writeHead(200, { "content-type": "image/webp" }).end(photo)).listen(9011, "localhost")
  photos.unref()

  const key = await timed("Database and backend build", async () => {
    const database = async () => {
      await sql("postgres", `drop database if exists ${DB} with (force)`, `create database ${DB}`)
      await start("migrate", ["medusa", "db:migrate"], backendDir, backendEnv).done
      await start("seed", ["medusa", "exec", "./src/scripts/seed-e2e.ts"], backendDir, backendEnv).done
      const rows = await sql(DB, "select k.token from api_key k where k.type = 'publishable' and k.title = 'Selected by Mike storefront' and k.revoked_at is null and k.deleted_at is null")
      if (rows.length !== 1) throw new Error("Expected one storefront key in the new database.")
      return rows[0].token
    }
    const [token] = await Promise.all([database(), start("backend-build", ["medusa", "build"], backendDir, backendEnv).done])
    return token
  })

  shared.E2E_STORE_KEY = key // public: it is in every shop page

  const built = join(backendDir, ".medusa", "server")
  let backend
  // One after the other: at start-up Medusa saves its email sender in the database, and the last one
  // to start wins. Admin's copy only prints emails; the tests need the backend's, which sends them.
  const servers = async () => {
    await ready(`${ADMIN}/health`, start("admin", ["medusa", "start"], built, { ...backendEnv, NODE_ENV: "test", PORT: "9012", MEDUSA_WORKER_MODE: "server" }))
    backend = start("backend", ["medusa", "start"], built, backendEnv)
    await ready(`${BACKEND}/health`, backend)
  }
  await timed("Backend start and shop build", () =>
    // The key is part of the build, so a new database always needs a new shop build.
    Promise.all([servers(), start("shop-build", ["next", "build"], shopDir, shopEnv(key)).done])
  )
  await ready(`${SHOP}/in`, start("shop", ["next", "start", "-p", "8010"], shopDir, shopEnv(key)))

  if (process.argv.includes("--serve")) {
    writeFileSync(join(here, ".results", "env.json"), JSON.stringify(shared))
    console.log(`Ready: shop ${SHOP}/in, admin ${ADMIN}/app. Press Ctrl+C to stop.`)
    return backend.done
  }
  await new Promise((resolve, reject) => {
    const child = spawn("npx", ["--no-install", "playwright", "test", "-c", here, ...process.argv.slice(2)], { cwd: shopDir, env: { ...process.env, ...shared }, stdio: "inherit" })
    child.on("error", reject)
    child.on("exit", (code) => ((process.exitCode = code ?? 1), resolve()))
  })
}

main()
  .catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
  .finally(stopAll)
