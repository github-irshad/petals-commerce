import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { AsyncLocalStorage } from "node:async_hooks"
import { randomUUID } from "node:crypto"
import { clientIp } from "../rate-limit"
import { describeAdminAction, isAudited } from "./admin-action"
import { notedChange } from "./change"
import { priceSnapshot } from "./price-snapshot"
import type { SeenPrice } from "./prices"

/*
 * Who is behind an event (#49). Medusa's price and refund events say what
 * changed but not who did it, and subscribers run on the worker, long after
 * the request. So while a request runs, the events the audit trail listens
 * to are stamped with its signed-in person as they are sent. Events sent
 * outside a request (jobs, scripts) have no stamp and count as "system".
 */

export const ADMIN_ACTION_EVENT = "audit.admin_action"
/** A refund made outside Medusa's payments (UPI payout, payment without an order). */
export const REFUND_RECORDED_EVENT = "audit.refund_recorded"
export const PRICE_EVENTS = ["pricing.price.created", "pricing.price.updated", "pricing.price.deleted", "pricing.price.restored"]
export const REFUND_EVENTS = ["payment.refund.created", "payment.refund.updated"]
const STAMPED = new Set([...PRICE_EVENTS, ...REFUND_EVENTS, REFUND_RECORDED_EVENT])

export type AuditActor = { actor_type: "admin" | "seller" | "customer" | "system"; actor_id: string | null; ip: string | null; user_agent: string | null }
/** One price set right after a request changed it. */
export type CapturedPrices = { set: string; taken_at: string; prices: SeenPrice[] }
export const SYSTEM_ACTOR: AuditActor = { actor_type: "system", actor_id: null, ip: null, user_agent: null }

const TYPES: Record<string, AuditActor["actor_type"]> = { user: "admin", "api-key": "admin", seller_user: "seller", customer: "customer" }
const current = new AsyncLocalStorage<{ req: MedusaRequest; id: string }>()

export function actorOf(req: MedusaRequest): AuditActor {
  const auth = (req as { auth_context?: { actor_id?: string; actor_type?: string } }).auth_context
  const type = TYPES[auth?.actor_type ?? ""]
  if (!type || !auth?.actor_id) return SYSTEM_ACTOR
  // A shopper's address and device aren't needed to explain a refund.
  const staff = type !== "customer"
  return { actor_type: type, actor_id: auth.actor_id, ip: staff ? clientIp(req) : null, user_agent: staff ? (req.get?.("user-agent")?.slice(0, 300) ?? null) : null }
}

/** The person stamped on an event, or "system". */
export const eventActor = (metadata: unknown): AuditActor => (metadata as { audit_actor?: AuditActor } | undefined)?.audit_actor ?? SYSTEM_ACTOR

type Message = { name: string; data?: unknown; metadata?: Record<string, unknown> }
type Bus = { emit: (messages: Message | Message[], options?: Record<string, unknown>) => Promise<void> }
const stamped = new WeakSet<object>()

function stampEvents(bus: Bus) {
  if (stamped.has(bus)) return
  stamped.add(bus)
  const emit = bus.emit.bind(bus)
  bus.emit = async (messages, options) => {
    const run = current.getStore()
    const list = Array.isArray(messages) ? messages : [messages]
    if (!run || !list.some((m) => STAMPED.has(m.name))) return emit(messages, options)
    const prices = await capturePrices(run.req, list)
    return emit(
      list.map((m) => (STAMPED.has(m.name) ? { ...m, metadata: { ...m.metadata, audit_actor: actorOf(run.req), audit_request: run.id, ...(prices ? { audit_prices: prices(m) } : {}) } } : m)),
      options
    )
  }
}

const idsOf = (m: Message) => [(m.data as { id?: string | string[] } | undefined)?.id ?? []].flat()

/**
 * The prices as this request left them, sent along with the event. By the
 * time a subscriber runs, someone else may have changed them again, and
 * that change would be logged under this person's name.
 */
async function capturePrices(req: MedusaRequest, messages: Message[]): Promise<((m: Message) => CapturedPrices[]) | null> {
  const ids = messages.filter((m) => PRICE_EVENTS.includes(m.name)).flatMap(idsOf)
  if (!ids.length) return null
  try {
    const { setOf, prices } = await priceSnapshot(req.scope, ids)
    const taken_at = new Date().toISOString()
    return (m) => Array.from(new Set(idsOf(m).map((id) => setOf.get(id)).filter((s): s is string => !!s))).map((set) => ({ set, taken_at, prices: prices.get(set) ?? [] }))
  } catch (e) {
    // The subscriber then reads the prices itself.
    req.scope.resolve(ContainerRegistrationKeys.LOGGER).warn(`Audit trail: couldn't note the new prices: ${(e as Error).message}`)
    return null
  }
}

/** Tells the audit trail about a refund made outside Medusa's payments. The money has moved, so this never throws. */
export async function announceRefund(container: MedusaContainer, data: { key: string; entity_type: string; entity_id: string; after: Record<string, unknown> }) {
  try {
    await (container.resolve(Modules.EVENT_BUS) as unknown as Bus).emit({ name: REFUND_RECORDED_EVENT, data }, { attempts: 5, backoff: { type: "exponential", delay: 1000 } })
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`Audit trail: couldn't send refund ${data.key}: ${(e as Error).message}`)
  }
}

/** Runs the rest of the request so events sent from it know who is signed in. */
export function auditContext(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  stampEvents(req.scope.resolve(Modules.EVENT_BUS) as unknown as Bus)
  current.run({ req, id: randomUUID() }, () => next())
}

/** Sends every admin change that went through to the audit trail, after the answer is out. */
export function auditAdminActions(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const path = (req.originalUrl ?? req.url ?? "").split("?")[0].replace(/\/+$/, "")
  if (!isAudited(req.method, path)) return next()
  const bus = req.scope.resolve(Modules.EVENT_BUS) as unknown as Bus
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const occurred_at = new Date().toISOString()
  const actor = actorOf(req)
  if (actor.actor_type !== "admin") return next()
  // "close" always comes, also when the browser hangs up before the answer; the change may still have gone through then.
  res.once("close", () => {
    const answered = res.writableFinished
    if (answered && res.statusCode >= 400) return
    const action = describeAdminAction(req.method, path, req.body)
    const change = notedChange(req)
    const after = { ...action.after, ...(change ? { changed: change.after } : {}), ...(answered ? {} : { outcome: "unknown: the connection closed before the answer" }) }
    const data = { ...action, ...actor, before: change ? { changed: change.before } : null, after, occurred_at, dedupe_key: `admin:${randomUUID()}` }
    bus
      .emit({ name: ADMIN_ACTION_EVENT, data }, { attempts: 5, backoff: { type: "exponential", delay: 1000 } })
      .catch((e: Error) => logger.error(`Audit trail: couldn't send ${data.action}: ${e.message}`))
  })
  next()
}
