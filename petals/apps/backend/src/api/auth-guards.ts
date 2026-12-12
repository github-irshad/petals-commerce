import {
  authenticate,
  type MedusaNextFunction,
  type MedusaRequest,
  type MedusaResponse,
} from "@medusajs/framework/http"
import { SELLER_ACTOR } from "../lib/seller-context"
import { assertHuman } from "../lib/human-check"

/**
 * Minimum password rule for seller logins (CLAUDE.md: where passwords exist,
 * enforce a strength rule): 12+ characters with letters and numbers, not
 * containing the email name.
 */
export function sellerPasswordRule(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const body = (req.body ?? {}) as { email?: unknown; password?: unknown }
  const password = typeof body.password === "string" ? body.password : ""
  const emailName = typeof body.email === "string" ? body.email.split("@")[0].toLowerCase() : ""
  const strong =
    password.length >= 12 &&
    password.length <= 128 &&
    /[a-zA-Z]/.test(password) &&
    /[0-9]/.test(password) &&
    !(emailName.length >= 4 && password.toLowerCase().includes(emailName))
  if (!strong) {
    res.status(400).json({
      type: "invalid_data",
      message: "Use at least 12 characters with letters and numbers, and don't include your email name.",
    })
    return
  }
  next()
}

/** Bot check for public sign-up forms: token in the x-turnstile-token header. */
export async function humanCheck(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    await assertHuman(req.get("x-turnstile-token") ?? undefined, req.ip)
    next()
  } catch (error) {
    next(error)
  }
}

const requireSeller = authenticate(SELLER_ACTOR, ["session", "bearer"])
const allowNewSellerLogin = authenticate(SELLER_ACTOR, ["session", "bearer"], { allowUnregistered: true })
const REGISTER_PATH = "/seller/v1/register"

/**
 * Auth for every /seller/v1 route (deny by default). Only POST
 * /seller/v1/register accepts a login that has no seller user yet.
 */
export function sellerAuth(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const path = (req.originalUrl ?? req.url ?? "").split("?")[0].replace(/\/+$/, "")
  if (req.method === "POST" && path === REGISTER_PATH) {
    return allowNewSellerLogin(req, res, next)
  }
  return requireSeller(req, res, next)
}

const FAILURE_WINDOW_MS = 60 * 60 * 1000
const FAILURES_BEFORE_CHECK = 5
const loginFailures = new Map<string, { count: number; resetAt: number }>()

/**
 * Per-account brute-force guard without lockouts: only FAILED logins are
 * counted per email. After 5 failures in an hour, that email needs the bot
 * check (x-turnstile-token) to try again, instead of being blocked, so a
 * stranger can slow guessing but can't lock the real seller out. A
 * successful login clears the count. In-memory until #36 moves it to Valkey.
 */
export async function loginStepUp(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const email = String((req.body as { email?: unknown })?.email ?? "").trim().toLowerCase().slice(0, 254)
  if (!email) return next()
  const now = Date.now()
  const entry = loginFailures.get(email)
  if (entry && entry.resetAt <= now) loginFailures.delete(email)
  const failures = loginFailures.get(email)?.count ?? 0

  res.on("finish", () => {
    if (res.statusCode === 200) {
      loginFailures.delete(email)
    } else if (res.statusCode === 401) {
      const current = loginFailures.get(email)
      if (current && current.resetAt > Date.now()) current.count += 1
      else loginFailures.set(email, { count: 1, resetAt: Date.now() + FAILURE_WINDOW_MS })
      if (loginFailures.size > 10_000) {
        for (const [k, v] of loginFailures) if (v.resetAt <= Date.now()) loginFailures.delete(k)
      }
    }
  })

  if (failures < FAILURES_BEFORE_CHECK) return next()
  try {
    await assertHuman(req.get("x-turnstile-token") ?? undefined, req.ip)
    next()
  } catch (error) {
    next(error)
  }
}
