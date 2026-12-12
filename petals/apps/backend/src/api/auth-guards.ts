import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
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
