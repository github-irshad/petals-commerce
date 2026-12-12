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
// Backstop even with the bot check passed; high so a stranger can't use it
// to lock a seller out in practice.
const ATTEMPTS_HARD_CAP = 200
const MAX_TRACKED = 10_000
const loginAttempts = new Map<string, { count: number; resetAt: number }>()

function track(email: string, now: number) {
  let entry = loginAttempts.get(email)
  if (!entry || entry.resetAt <= now) {
    loginAttempts.delete(email)
    if (loginAttempts.size >= MAX_TRACKED) {
      // Hard size limit: evict the oldest entry (Map keeps insertion order).
      const oldest = loginAttempts.keys().next().value
      if (oldest !== undefined) loginAttempts.delete(oldest)
    }
    entry = { count: 0, resetAt: now + FAILURE_WINDOW_MS }
    loginAttempts.set(email, entry)
  }
  return entry
}

/**
 * Per-account brute-force guard without lockouts. Every attempt is counted
 * when it arrives (so parallel guesses can't slip past), and a successful
 * login clears the count; other non-401 answers give the slot back. After 5
 * attempts in an hour that email needs the bot check (x-turnstile-token)
 * instead of being blocked; a high hard cap is the backstop. In-memory per
 * process until #36 moves it to Valkey with atomic counters.
 */
export async function loginStepUp(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const email = String((req.body as { email?: unknown })?.email ?? "").trim().toLowerCase().slice(0, 254)
  if (!email) return next()
  const entry = track(email, Date.now())
  entry.count += 1
  const attempt = entry.count

  res.on("finish", () => {
    if (res.statusCode === 200) {
      loginAttempts.delete(email)
    } else if (res.statusCode !== 401) {
      const current = loginAttempts.get(email)
      if (current && current.count > 0) current.count -= 1
    }
  })

  if (attempt > ATTEMPTS_HARD_CAP) {
    res.status(429).json({ type: "too_many_requests", message: "Too many attempts. Please try again later or reset your password." })
    return
  }
  if (attempt <= FAILURES_BEFORE_CHECK) return next()
  try {
    await assertHuman(req.get("x-turnstile-token") ?? undefined, req.ip)
    next()
  } catch (error) {
    next(error)
  }
}
