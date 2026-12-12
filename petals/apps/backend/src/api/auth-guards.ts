import {
  authenticate,
  type MedusaNextFunction,
  type MedusaRequest,
  type MedusaResponse,
} from "@medusajs/framework/http"
import { SELLER_ACTOR } from "../lib/seller-context"
import { assertHuman } from "../lib/human-check"
import { releaseUnverifiedSellerEmailWorkflow } from "../workflows/release-unverified-seller-email"
import { clientIp } from "../lib/rate-limit"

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
    await assertHuman(req.get("x-turnstile-token") ?? undefined, clientIp(req))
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
const MAX_TRACKED = 10_000
const loginAttempts = new Map<string, { count: number; resetAt: number }>()

/** Returns the entry for this email, or null when the table is full of live entries. */
function track(email: string, now: number) {
  const entry = loginAttempts.get(email)
  if (entry && entry.resetAt > now) return entry
  loginAttempts.delete(email)
  if (loginAttempts.size >= MAX_TRACKED) {
    for (const [k, v] of loginAttempts) if (v.resetAt <= now) loginAttempts.delete(k)
  }
  if (loginAttempts.size >= MAX_TRACKED) return null // never evict live counters
  const fresh = { count: 0, resetAt: now + FAILURE_WINDOW_MS }
  loginAttempts.set(email, fresh)
  return fresh
}

/**
 * Per-account brute-force guard that never locks an account. Every attempt
 * is counted when it arrives (parallel guesses can't slip past); a
 * successful login clears the count, other non-401 answers give the slot
 * back. After 5 attempts in an hour that email needs the bot check
 * (x-turnstile-token) for each further try, which stops automated guessing
 * without letting a stranger block the real seller. If the table is full,
 * untracked emails also need the bot check (fail closed). In-memory per
 * process until #36 moves it to Valkey with atomic counters.
 */
export async function loginStepUp(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const email = String((req.body as { email?: unknown })?.email ?? "").trim().toLowerCase().slice(0, 254)
  if (!email) return next()
  const entry = track(email, Date.now())
  if (entry) {
    entry.count += 1
    res.on("finish", () => {
      if (res.statusCode === 200) {
        loginAttempts.delete(email)
      } else if (res.statusCode !== 401 && entry.count > 0) {
        entry.count -= 1
      }
    })
  }
  if (entry && entry.count <= FAILURES_BEFORE_CHECK) return next()
  try {
    await assertHuman(req.get("x-turnstile-token") ?? undefined, clientIp(req))
    next()
  } catch (error) {
    next(error)
  }
}

/**
 * Before a seller sign-up: if the email is held by an old sign-up that
 * never confirmed it, release it so the real owner can register (#201).
 */
export async function releaseUnverifiedSellerEmail(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  const email = typeof (req.body as { email?: unknown })?.email === "string" ? (req.body as { email: string }).email.trim().toLowerCase() : ""
  if (email) {
    try {
      await releaseUnverifiedSellerEmailWorkflow(req.scope).run({ input: { email } })
    } catch {
      // Never block sign-up because of this; the normal "already exists" applies.
    }
  }
  next()
}
