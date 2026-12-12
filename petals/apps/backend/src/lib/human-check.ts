import { MedusaError } from "@medusajs/framework/utils"

/**
 * Bot protection for public forms (seller sign-up now; sign-in, newsletter
 * and tickets later). Provider-neutral (ADR-003): Cloudflare Turnstile when
 * TURNSTILE_SECRET_KEY is set. Without a key it is skipped outside
 * production and refused in production, so a missing key can't silently
 * turn the check off.
 */
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
const TIMEOUT_MS = 5000

export async function assertHuman(token: string | undefined, remoteIp?: string): Promise<void> {
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Bot protection is not configured.")
    }
    return
  }
  if (!token) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Please complete the security check.")
  }
  const body = new URLSearchParams({ secret, response: token })
  if (remoteIp) body.set("remoteip", remoteIp)
  let ok = false
  try {
    const res = await fetch(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(TIMEOUT_MS) })
    ok = res.ok && ((await res.json()) as { success?: boolean }).success === true
  } catch {
    ok = false
  }
  if (!ok) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The security check failed. Please try again.")
  }
}
