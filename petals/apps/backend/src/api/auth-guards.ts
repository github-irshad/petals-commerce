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
import { counterStore } from "../lib/counter-store"

/**
 * Minimum password rule for seller logins (CLAUDE.md: where passwords exist,
 * enforce a strength rule): 12+ characters with letters and numbers, not
 * containing the email name.
 */
export const SELLER_PASSWORD_RULE = "Use at least 12 characters with letters and numbers, and don't include your email name."

export function strongSellerPassword(password: string, email: string): boolean {
  const emailName = email.split("@")[0].toLowerCase()
  return (
    password.length >= 12 &&
    password.length <= 128 &&
    /[a-zA-Z]/.test(password) &&
    /[0-9]/.test(password) &&
    !(emailName.length >= 4 && password.toLowerCase().includes(emailName))
  )
}

export function sellerPasswordRule(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const body = (req.body ?? {}) as { email?: unknown; password?: unknown }
  const password = typeof body.password === "string" ? body.password : ""
  if (!strongSellerPassword(password, typeof body.email === "string" ? body.email : "")) {
    res.status(400).json({
      type: "invalid_data",
      message: SELLER_PASSWORD_RULE,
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
// Shared across servers through Valkey (board #191); in memory it fails
// closed when full: untracked emails need the bot check.
const loginAttempts = counterStore("refuse")

/**
 * Per-account brute-force guard that never locks an account. Every attempt
 * is counted when it arrives (parallel guesses can't slip past); a
 * successful login clears the count, other non-401 answers give the slot
 * back. After 5 attempts in an hour that email needs the bot check
 * (x-turnstile-token) for each further try, which stops automated guessing
 * without letting a stranger block the real seller. If the table is full,
 * untracked emails also need the bot check (fail closed). Counters are
 * shared through Valkey when REDIS_URL is set (board #191).
 */
export async function loginStepUp(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const email = String((req.body as { email?: unknown })?.email ?? "").trim().toLowerCase().slice(0, 254)
  if (!email) return next()
  const key = `login:${email}`
  const { count } = await loginAttempts.hit(key, FAILURE_WINDOW_MS)
  res.on("finish", () => {
    if (res.statusCode === 200) void loginAttempts.clear(key)
    else if (res.statusCode !== 401) void loginAttempts.undo(key)
  })
  if (count <= FAILURES_BEFORE_CHECK) return next()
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

/**
 * Shoppers sign in only with mobile + one-time code (board #33, CLAUDE.md:
 * no passwords). Medusa's built-in customer password routes are closed.
 */
export function noCustomerPasswords(_req: MedusaRequest, res: MedusaResponse) {
  res.status(404).json({ type: "not_found", message: "Sign in with your mobile number." })
}
