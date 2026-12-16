import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"

/*
 * Admin two-step sign-in is required (board #37). Medusa's own check only
 * asks for the code from logins that already turned two-step on, so this
 * guard blocks the admin API for team members who haven't, except the few
 * reads the admin needs to open Profile and set it up.
 *
 * - The login token says two-step is on: Medusa already required the code.
 * - The token says off but the login has an enabled factor (turned on after
 *   signing in): sign in again, so the code is asked for.
 * - No factor: only the setup reads below work until it is turned on.
 *
 * Always on outside development and tests; there it is on only with
 * ADMIN_MFA_REQUIRED=true. Secret API keys (actor "api-key") and invite
 * acceptance (no user yet) are not affected.
 */

// GET only: what the admin shell and Profile page need before two-step is on
// (the signed-in user, store name, and the admin's own layout settings).
const SETUP_READS = new Set([
  "/admin/users/me",
  "/admin/stores",
  "/admin/feature-flags",
  "/admin/modules",
  "/admin/search-indexes",
  "/admin/cloud/announcements",
  "/admin/layouts/configurations",
])
const isSetupRead = (p: string) => SETUP_READS.has(p) || /^\/admin\/layouts\/[a-z0-9._-]+\/configuration$/i.test(p)

type AuthContext = { actor_id?: string; actor_type?: string; auth_identity_id?: string; mfa_enabled?: boolean }

const isLocal = () => process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test"

export function adminMfaRequired(): boolean {
  return !isLocal() || process.env.ADMIN_MFA_REQUIRED === "true"
}

const path = (req: MedusaRequest) => (req.originalUrl ?? req.url ?? "").split("?")[0].replace(/\/+$/, "")

export async function requireAdminMfa(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const auth = (req as { auth_context?: AuthContext }).auth_context
  if (!adminMfaRequired() || auth?.actor_type !== "user" || !auth.actor_id) return next()
  if (!isLocal() && !process.env.AUTH_MFA_ENCRYPTION_KEY) {
    res.status(503).json({ type: "unexpected_state", message: "Two-step sign-in isn't set up on this server yet." })
    return
  }
  if (auth.mfa_enabled) return next()

  if (req.method === "GET" && isSetupRead(path(req))) return next()
  try {
    const enabled = auth.auth_identity_id
      ? await req.scope.resolve(Modules.AUTH).listAuthMfa({ auth_identity_id: auth.auth_identity_id, status: "enabled" }, { select: ["id"], take: 1 })
      : []
    if (enabled.length) {
      res.status(401).json({ type: "unauthorized", message: "Two-step sign-in is on for your account. Please sign in again." })
      return
    }
    res.status(403).json({
      type: "not_allowed",
      message: "Turn on two-step sign-in first: open Profile and set up an authenticator app.",
    })
  } catch (error) {
    next(error)
  }
}
