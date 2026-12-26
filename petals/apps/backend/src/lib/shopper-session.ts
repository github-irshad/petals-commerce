import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, generateEntityId, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { SHOPPER_AUTH_MODULE } from "../modules/shopper-auth"
import type ShopperAuthModuleService from "../modules/shopper-auth/service"
import { getBrandConfigForSalesChannels } from "./brand-config"
import { requestDevice } from "./device-label"
import { SELLER_ACTOR } from "./seller-context"

/*
 * Shopper and seller sessions that can be ended everywhere (board #166, #35,
 * #131). Tokens are stateless, so each login (auth identity) keeps a
 * session_version in its app_metadata, which they can't write. Every
 * token we issue carries the version it was issued under; "sign out on my
 * other devices", changing the mobile number and changing or resetting a
 * seller password raise it, and any older
 * token is refused from then on.
 *
 * A shopper's token also names its session (#206): one shopper_session row
 * per signed-in device, at most `max_shopper_sessions` (brand settings) per
 * account. The token works only while its row exists.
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

const sessions = (container: MedusaContainer) => container.resolve(SHOPPER_AUTH_MODULE) as ShopperAuthModuleService

/** Which device is signing in, and how many the account may have. */
export type SignIn = { device: string; cap: number }
export const DEFAULT_SESSION_CAP = 5

export async function signInFrom(req: MedusaRequest): Promise<SignIn> {
  const channels = (req as { publishable_key_context?: { sales_channel_ids?: string[] } }).publishable_key_context?.sales_channel_ids ?? []
  const brand = await getBrandConfigForSalesChannels(req.scope, channels, ["max_shopper_sessions"])
  return { device: requestDevice(req), cap: brand?.max_shopper_sessions ?? DEFAULT_SESSION_CAP }
}

async function signCustomerToken(container: MedusaContainer, customerId: string, identityId: string, sessionId: string) {
  const version = versionOf(await identityMeta(container, identityId))
  const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  const http = projectConfig.http as { jwtSecret?: string; jwtExpiresIn?: string }
  const token = generateJwtToken(
    { actor_id: customerId, actor_type: "customer", auth_identity_id: identityId, app_metadata: { customer_id: customerId, session_version: version, session_id: sessionId } },
    { secret: http.jwtSecret!, expiresIn: http.jwtExpiresIn || "1d" }
  )
  const { exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) as { exp: number }
  return { token, expiresAt: new Date(exp * 1000) }
}

/** Signs a shopper in on a device: a new session, and the oldest one ends when the account has too many. */
export async function customerToken(container: MedusaContainer, customerId: string, identityId: string, from: SignIn): Promise<string> {
  const id = generateEntityId(undefined, "shs")
  const { token, expiresAt } = await signCustomerToken(container, customerId, identityId, id)
  const now = new Date()
  await sessions(container).startSession({ id, auth_identity_id: identityId, customer_id: customerId, device: from.device, signed_in_at: now, last_seen_at: now, expires_at: expiresAt }, from.cap)
  return token
}

/** A fresh token for the session this request came with, after the others were ended. */
export async function renewCustomerToken(req: MedusaRequest, customerId: string, identityId: string): Promise<string> {
  const id = sessionIdOf(req)
  // Signed in before devices were recorded: record it now.
  if (!id) return customerToken(req.scope, customerId, identityId, await signInFrom(req))
  const { token, expiresAt } = await signCustomerToken(req.scope, customerId, identityId, id)
  await sessions(req.scope).updateShopperSessions({ id, expires_at: expiresAt, last_seen_at: new Date() })
  return token
}

export const sessionIdOf = (req: MedusaRequest): string | null => {
  const id = (req as { auth_context?: AuthContext }).auth_context?.app_metadata?.session_id
  return typeof id === "string" && id ? id : null
}

/** The login's signed-in devices, latest sign-in first. */
export async function listSessions(container: MedusaContainer, identityId: string, currentId: string | null) {
  const rows = await sessions(container).listShopperSessions({ auth_identity_id: identityId, expires_at: { $gt: new Date() } }, { order: { signed_in_at: "DESC", id: "DESC" }, take: 50 })
  return rows.map((s) => ({ id: s.id, device: s.device, signed_in_at: s.signed_in_at, last_seen_at: s.last_seen_at, current: s.id === currentId }))
}

/** Signs one device of this login out. False when it isn't theirs or is already out. */
export const endSession = async (container: MedusaContainer, identityId: string, id: string) => (await sessions(container).endSessions(identityId, { id })) > 0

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

/**
 * Ends every session of this login made before now, also `keep`'s old token
 * (it gets a fresh one). Returns the new version.
 */
export async function endOtherSessions(container: MedusaContainer, identityId: string, keep?: string | null): Promise<number> {
  const meta = await identityMeta(container, identityId)
  const next = versionOf(meta) + 1
  await container.resolve(Modules.AUTH).updateAuthIdentities({ id: identityId, app_metadata: { ...meta, session_version: next } })
  // Sellers have no session rows; for them this does nothing.
  await sessions(container).endSessions(identityId, { keep })
  return next
}

type AuthContext = { actor_id?: string; actor_type?: string; auth_identity_id?: string; app_metadata?: Meta }

/** "Last used" is written at most this often per session. */
const SEEN_EVERY_MS = 5 * 60_000

/** True while the token's own session is there. Tokens from before #206 name none; they run out within a day. */
async function sessionLives(req: MedusaRequest, auth: AuthContext): Promise<boolean> {
  const id = auth.actor_type === "customer" ? sessionIdOf(req) : null
  if (!id) return true
  const svc = sessions(req.scope)
  const [s] = await svc.listShopperSessions({ id, auth_identity_id: auth.auth_identity_id }, { take: 1 })
  const now = Date.now()
  if (!s || new Date(s.expires_at).getTime() <= now) return false
  if (now - new Date(s.last_seen_at).getTime() > SEEN_EVERY_MS) await svc.updateShopperSessions({ id, last_seen_at: new Date(now) }).catch(() => undefined)
  return true
}

/**
 * Medusa's token refresh makes a token without its session, which would get
 * past the cap, so shoppers can't use it (the storefront doesn't).
 */
export function noShopperTokenRefresh(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if ((req as { auth_context?: AuthContext }).auth_context?.actor_type !== "customer") return next()
  res.status(401).json({ type: "unauthorized", message: "Your session has ended. Please sign in again." })
}

const ENDABLE = ["customer", SELLER_ACTOR]

/**
 * On every store and seller request (and token refresh) made with a shopper
 * or seller token: refuse it if its login has ended its sessions since the token was issued.
 */
export async function requireCurrentSession(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const auth = (req as { auth_context?: AuthContext }).auth_context
  if (!auth || !ENDABLE.includes(auth.actor_type ?? "") || !auth.actor_id || !auth.auth_identity_id) return next()
  try {
    const [meta, lives] = await Promise.all([identityMeta(req.scope, auth.auth_identity_id), sessionLives(req, auth)])
    if (!lives || versionOf(auth.app_metadata) < versionOf(meta)) {
      res.status(401).json({ type: "unauthorized", message: "Your session has ended. Please sign in again." })
      return
    }
    next()
  } catch {
    // The login is gone (e.g. the account was deleted).
    res.status(401).json({ type: "unauthorized", message: "Your session has ended. Please sign in again." })
  }
}
