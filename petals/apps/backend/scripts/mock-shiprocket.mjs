#!/usr/bin/env node
// Our mock of Shiprocket's API for development (EC-309). Run: npm run mock:shiprocket
// Uses the SHIPROCKET_* values in .env, so the backend and this agree. Parcels are kept in
// .cache/mock-shiprocket.json (git ignores it); delete the file to start again.
import { mkdirSync } from "node:fs"
import { shiprocketMock } from "../integration-tests/helpers/shiprocket-mock.ts"

const base = new URL(process.env.SHIPROCKET_BASE_URL || "http://localhost:9050/v1/external")
const { SHIPROCKET_EMAIL: email, SHIPROCKET_PASSWORD: password, SHIPROCKET_WEBHOOK_TOKEN: webhookToken } = process.env
if (!["localhost", "127.0.0.1"].includes(base.hostname) || !email || !password || !webhookToken) {
  console.error("Set the SHIPROCKET_* values for local development in apps/backend/.env first (see .env.template).")
  process.exit(1)
}
const webhookUrl = process.env.MOCK_SHIPROCKET_WEBHOOK_URL || "http://localhost:9000/hooks/v1/delivery-updates/partner-1"
mkdirSync(".cache", { recursive: true })
await shiprocketMock({ webhookUrl, webhookToken, email, password, file: ".cache/mock-shiprocket.json" }).start(Number(base.port) || 9050)
console.log(`Mock Shiprocket: open http://localhost:${base.port || 9050} to move parcels along. Updates go to ${webhookUrl}`)
