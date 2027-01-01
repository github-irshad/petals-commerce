import { MedusaError } from "@medusajs/framework/utils"
import { BookingError, withTimeout } from "../provider"

/*
 * Calls to Shiprocket's API (EC-309). Any call to its live address
 * changes the live account, and assigning an AWB charges its wallet; its
 * sandbox only takes requests from its own web page. So nothing outside this
 * machine is called unless SHIPROCKET_ALLOW_REAL_BOOKINGS=true; development
 * uses our mock
 * (npm run mock:shiprocket).
 */
const TIMEOUT_MS = 10_000
/** Tokens last 10 days; a new one is asked for a day early. */
const TOKEN_MS = 9 * 86_400_000

type Row = Record<string, any>
type Config = { baseUrl: string; email: string; password: string; webhookToken: string; contactEmail: string }

const THIS_MACHINE = ["localhost", "127.0.0.1", "host.docker.internal"]

/** Null when it isn't set up, or would book real couriers without the setting that allows it. */
export function shiprocketConfig(env: NodeJS.ProcessEnv = process.env): Config | null {
  const { SHIPROCKET_BASE_URL: baseUrl, SHIPROCKET_EMAIL: email, SHIPROCKET_PASSWORD: password, SHIPROCKET_WEBHOOK_TOKEN: webhookToken, SHIPROCKET_CONTACT_EMAIL: contactEmail } = env
  if (!baseUrl || !email || !password || !webhookToken || !contactEmail) return null
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    return null
  }
  if (THIS_MACHINE.includes(url.hostname) ? env.NODE_ENV === "production" : url.protocol !== "https:" || env.SHIPROCKET_ALLOW_REAL_BOOKINGS !== "true") return null
  return { baseUrl: baseUrl.replace(/\/+$/, ""), email, password, webhookToken, contactEmail }
}

/** Our own mock has no tracking page for shoppers. */
export const isMock = (c: Config) => THIS_MACHINE.includes(new URL(c.baseUrl).hostname)

let token: { value: string; until: number; key: string } | null = null

async function send(c: Config, method: "GET" | "POST", path: string, body: Row | undefined, bearer: string | null) {
  try {
    return await withTimeout(TIMEOUT_MS, async (signal) => {
      const res = await fetch(`${c.baseUrl}${path}`, {
        method,
        signal,
        headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      return { status: res.status, body: ((await res.json().catch(() => ({}))) ?? {}) as Row }
    })
  } catch {
    throw new BookingError("Shiprocket didn't answer. Try again: a booking that did go through is picked up, not made twice.")
  }
}

async function signIn(c: Config) {
  const key = `${c.baseUrl} ${c.email}`
  if (token && token.key === key && token.until > Date.now()) return token.value
  const res = await send(c, "POST", "/auth/login", { email: c.email, password: c.password }, null)
  if (res.status !== 200 || typeof res.body.token !== "string") throw new BookingError("Shiprocket refused our sign-in. Check its API user in the server's settings.")
  token = { value: res.body.token, until: Date.now() + TOKEN_MS, key }
  return token.value
}

/** One call, signed in; an expired token is replaced once. The caller checks the body: many failures come back as 200. */
export async function shiprocket(method: "GET" | "POST", path: string, body?: Row) {
  const c = shiprocketConfig()
  if (!c) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Shiprocket isn't set up on this server.")
  const first = await send(c, method, path, body, await signIn(c))
  if (first.status !== 401) return first
  token = null
  return send(c, method, path, body, await signIn(c))
}
