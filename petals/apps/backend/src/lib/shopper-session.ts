import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { SELLER_ACTOR } from "./seller-context"

/*
 * Shopper and seller sessions that can be ended everywhere (board #166, #35,
 * #131). Tokens are stateless, so each login (auth identity) keeps a
 * session_version in its app_metadata, which they can't write. Every
 * token we issue carries the version it was issued under; "sign out on my
 * other devices", changing the mobile number and changing or resetting a
 * seller password raise it, and any older
 * token is refused from then on.
 */

type Meta = Record<string, unknown> | null | undefined
const versionOf = (meta: Meta) => {
  const v = Number((meta ?? {}).session_version ?? 0)
  return Number.isInteger(v) && v >= 0 ? v : 0
}

async function identityMeta(container: MedusaContainer, identityId: string): Promise<Record<string, unknown>> {
  const identity = (await container.resolve(Modules.AUTH).retrieveAuthIdentity(identityId, { select: ["id", "app_metadata"] })) as {
    app_metadata?: Record<string, unknown> | null
  }
  return identity.app_metadata ?? {}
}

/** A signed-in shopper token for the login's current session version. */
export async function customerToken(container: MedusaContainer, customerId: string, identityId: string): Promise<string> {
  const version = versionOf(await identityMeta(container, identityId))
  const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  const http = projectConfig.http as { jwtSecret?: string; jwtExpiresIn?: string }
  return generateJwtToken(
    { actor_id: customerId, actor_type: "customer", auth_identity_id: identityId, app_metadata: { customer_id: customerId, session_version: version } },
    { secret: http.jwtSecret!, expiresIn: http.jwtExpiresIn || "1d" }
  )
}

/** A Seller Centre token for the login's current session version, shaped like the one Medusa's sign-in gives. */
export async function sellerToken(container: MedusaContainer, sellerUserId: string, identityId: string): Promise<string> {
  const version = versionOf(await identityMeta(container, identityId))
  const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  const http = projectConfig.http as { jwtSecret?: string; jwtExpiresIn?: string }
  return generateJwtToken(
    { actor_id: sellerUserId, actor_type: SELLER_ACTOR, auth_identity_id: identityId, auth_provider: "emailpass", app_metadata: { [`${SELLER_ACTOR}_id`]: sellerUserId, session_version: version } },
    { secret: http.jwtSecret!, expiresIn: http.jwtExpiresIn || "1d" }
  )
}

/** Ends every session of this login made before now. Returns the new version. */
export async function endOtherSessions(container: MedusaContainer, identityId: string): Promise<number> {
  const meta = await identityMeta(container, identityId)
  const next = versionOf(meta) + 1
  await container.resolve(Modules.AUTH).updateAuthIdentities({ id: identityId, app_metadata: { ...meta, session_version: next } })
  return next
}

type AuthContext = { actor_id?: string; actor_type?: string; auth_identity_id?: string; app_metadata?: Meta }

const ENDABLE = ["customer", SELLER_ACTOR]

/**
 * On every store and seller request (and token refresh) made with a shopper
 * or seller token: refuse it if its login has ended its sessions since the token was issued.
 */
export async function requireCurrentSession(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const auth = (req as { auth_context?: AuthContext }).auth_context
  if (!auth || !ENDABLE.includes(auth.actor_type ?? "") || !auth.actor_id || !auth.auth_identity_id) return next()
  try {
    const current = versionOf(await identityMeta(req.scope, auth.auth_identity_id))
    if (versionOf(auth.app_metadata) < current) {
      res.status(401).json({ type: "unauthorized", message: "Your session has ended. Please sign in again." })
      return
    }
    next()
  } catch {
    // The login is gone (e.g. the account was deleted).
    res.status(401).json({ type: "unauthorized", message: "Your session has ended. Please sign in again." })
  }
}
