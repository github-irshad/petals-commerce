import { readFileSync } from "node:fs"
import { join } from "node:path"

/** Addresses and sign-ins shared by the tests, from run.mjs (or its last `--serve`). */
const saved: Record<string, string> = (() => {
  try {
    return JSON.parse(readFileSync(join(__dirname, ".results", "env.json"), "utf8"))
  } catch {
    return {}
  }
})()
const need = (name: string) => {
  const v = process.env[name] ?? saved[name]
  if (!v) throw new Error(`${name} is missing: start the tests with "npm run test:e2e" (e2e/run.mjs).`)
  return v
}

export const SHOP = need("E2E_SHOP_URL")
export const BACKEND = need("E2E_BACKEND_URL")
export const ADMIN = need("E2E_ADMIN_URL")
export const MAIL = need("E2E_MAIL_URL")
export const PASSWORD = need("E2E_PASSWORD")
export const SELLER_EMAIL = need("E2E_SELLER_EMAIL")
export const ADMIN_EMAIL = need("E2E_ADMIN_EMAIL")
export const STORE_KEY = need("E2E_STORE_KEY")
