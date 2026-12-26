import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../../modules/seller"
import type SellerModuleService from "../../modules/seller/service"
import { SELLER_HEALTH_MODULE } from "../../modules/seller-health"
import type SellerHealthModuleService from "../../modules/seller-health/service"
import { setSellerLevelWorkflow } from "../../workflows/seller-health"
import { isoDate, todayInIndia } from "../delivery/dates"
import { sellerNumbers } from "./metrics"
import { DEFAULT_RULES, GRACE_DAYS, metricViews, nextStep, type ActiveAction, type AdminSellerHealthQueryType, type HealthRules, type Metric, type Numbers } from "./rules"

/* Seller performance (#129): the daily check, and what the seller and our team see. */

const TRADING = ["approved", "restricted", "paused"]
const DAY_MS = 86_400_000
const healthOf = (c: MedusaContainer) => c.resolve(SELLER_HEALTH_MODULE) as SellerHealthModuleService
const sellersOf = (c: MedusaContainer) => c.resolve(SELLER_MODULE) as SellerModuleService

/** The targets in force: the newest row, else the defaults. */
export async function healthRules(container: MedusaContainer): Promise<HealthRules> {
  const [row] = await healthOf(container).listSellerStandards({}, { order: { created_at: "DESC", id: "DESC" }, take: 1 })
  return (row?.rules as HealthRules | undefined) ?? DEFAULT_RULES
}

const BATCH = 200

/**
 * The daily check: writes each trading seller's numbers for today, then
 * warns, restricts, pauses or lifts as the rules say. Safe to run again the
 * same day. One seller failing doesn't stop the rest.
 */
export async function checkSellerHealth(container: MedusaContainer, now = new Date()) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const health = healthOf(container)
  const rules = await healthRules(container)
  const day = isoDate(todayInIndia(now))
  const done = { sellers: 0, started: 0, ended: 0, failed: 0 }
  for (let after = ""; ; ) {
    const sellers = await sellersOf(container).listSellers({ status: TRADING, id: { $gt: after } } as never, { select: ["id", "status"], order: { id: "ASC" }, take: BATCH })
    if (!sellers.length) break
    after = sellers[sellers.length - 1].id
    const ids = sellers.map((s) => s.id)
    const [numbers, saved, active, lifted] = await Promise.all([
      sellerNumbers(container, ids, now),
      health.listSellerMetrics({ seller_id: ids, day }, { select: ["id", "seller_id"], take: BATCH }),
      health.listSellerActions({ seller_id: ids, ended_at: null }, { take: BATCH }),
      health.listSellerActions({ seller_id: ids, ended_at: { $gt: new Date(now.getTime() - GRACE_DAYS * DAY_MS) }, ended_by: { $ne: "system" } } as never, { select: ["id", "seller_id", "ended_at"], take: BATCH * 10 }),
    ])
    const rowOf = new Map(saved.map((m) => [m.seller_id, m.id]))
    const known = ids.filter((id) => rowOf.has(id))
    const fresh = ids.filter((id) => !rowOf.has(id))
    if (known.length) await health.updateSellerMetrics(known.map((id) => ({ id: rowOf.get(id)!, numbers: numbers.get(id) as never, computed_at: now })))
    if (fresh.length) await health.createSellerMetrics(fresh.map((id) => ({ seller_id: id, day, numbers: numbers.get(id) as never, computed_at: now })))

    const activeOf = new Map(active.map((a) => [a.seller_id, a]))
    for (const s of sellers) {
      done.sellers++
      const a = activeOf.get(s.id) ?? null
      // Restricted or paused without a row here: set by hand before this existed, so left to our team.
      if (!a && s.status !== "approved") continue
      const ends = lifted.filter((l) => l.seller_id === s.id).map((l) => new Date(l.ended_at!).getTime())
      const grace = ends.length ? new Date(Math.max(...ends) + GRACE_DAYS * DAY_MS) : null
      const step = nextStep(numbers.get(s.id)!, rules, a as ActiveAction | null, grace, now)
      if (!step) continue
      try {
        await setSellerLevelWorkflow(container).run({
          input: { seller_id: s.id, level: step.type === "end" ? "lifted" : step.level, reason: step.reason, slipped: step.type === "start" ? step.slipped : null, by: "system", expected: a?.id ?? null },
        })
        if (step.type === "end") done.ended++
        else done.started++
      } catch (e) {
        done.failed++
        logger.error(`Seller health: ${s.id} not updated: ${(e as Error).message}`)
      }
    }
    if (sellers.length < BATCH) break
  }
  return done
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
type ActionRow = Awaited<ReturnType<SellerHealthModuleService["retrieveSellerAction"]>>

/** A step as the seller sees it: never who in our team took it. */
const actionView = (a: ActionRow) => ({
  id: a.id,
  level: a.level,
  reason: a.reason,
  starts_at: iso(a.starts_at)!,
  ended_at: iso(a.ended_at),
  ended_reason: a.ended_reason,
  appeal: a.appeal_status ? { status: a.appeal_status, text: a.appeal_text, sent_at: iso(a.appealed_at), note: a.appeal_note } : null,
  can_appeal: !a.ended_at && !a.appeal_status,
})

/** Today's saved numbers, or counted now for a seller the daily check hasn't seen yet. */
async function latestNumbers(container: MedusaContainer, sellerId: string, now: Date) {
  const [row] = await healthOf(container).listSellerMetrics({ seller_id: sellerId }, { order: { day: "DESC" }, take: 1 })
  if (row) return { numbers: row.numbers as unknown as Numbers, at: iso(row.computed_at)! }
  return { numbers: (await sellerNumbers(container, [sellerId], now)).get(sellerId)!, at: now.toISOString() }
}

/** GET /seller/v1/performance, and the admin's view of one seller. */
export async function sellerPerformance(container: MedusaContainer, sellerId: string, now = new Date()) {
  const [rules, latest, actions] = await Promise.all([
    healthRules(container),
    latestNumbers(container, sellerId, now),
    healthOf(container).listSellerActions({ seller_id: sellerId }, { order: { starts_at: "DESC", id: "DESC" }, take: 20 }),
  ])
  const metrics = metricViews(latest.numbers, rules)
  const active = actions.find((a) => !a.ended_at) ?? null
  return {
    computed_at: latest.at,
    health: active ? active.level : metrics.some((m) => m.state === "slipped") ? ("slipping" as const) : ("good" as const),
    min_orders: rules.min_orders,
    metrics,
    active: active ? actionView(active) : null,
    history: actions.filter((a) => a.ended_at).map(actionView),
  }
}

/** Only what the dashboard's "Your standards" shows. */
export async function sellerStandards(container: MedusaContainer, sellerId: string, now = new Date()) {
  const [rules, latest] = await Promise.all([healthRules(container), latestNumbers(container, sellerId, now)])
  return metricViews(latest.numbers, rules).map(({ key, label, days, kind, rate, target, state }) => ({ key, label, days, kind, rate, target, state }))
}

/** GET /admin/v1/seller-health. */
export async function listSellerHealth(container: MedusaContainer, { view, limit, offset }: AdminSellerHealthQueryType) {
  const health = healthOf(container)
  const rules = await healthRules(container)
  let ids: string[]
  let count: number
  if (view === "all") {
    const [rows, n] = await sellersOf(container).listAndCountSellers({ status: [...TRADING, "suspended"] }, { select: ["id"], order: { display_name: "ASC", id: "ASC" }, take: limit, skip: offset })
    ids = rows.map((r) => r.id)
    count = n
  } else {
    const [rows, n] = await health.listAndCountSellerActions({ ended_at: null, ...(view === "appeals" ? { appeal_status: "open" } : {}) } as never, {
      select: ["id", "seller_id"],
      order: view === "appeals" ? { appealed_at: "ASC", id: "ASC" } : { starts_at: "DESC", id: "DESC" },
      take: limit,
      skip: offset,
    })
    ids = rows.map((r) => r.seller_id)
    count = n
  }
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const [sellers, actions, metrics] = ids.length
    ? await Promise.all([
        sellersOf(container).listSellers({ id: ids }, { select: ["id", "display_name", "status"], take: limit }),
        health.listSellerActions({ seller_id: ids, ended_at: null }, { take: limit }),
        knex.raw(`select distinct on (seller_id) seller_id, numbers from seller_metric where seller_id = any(?) and deleted_at is null order by seller_id, day desc`, [ids]).then((r: { rows: { seller_id: string; numbers: Numbers }[] }) => r.rows),
      ])
    : [[], [], []]
  return {
    sellers: ids.flatMap((id) => {
      const s = sellers.find((x) => x.id === id)
      if (!s) return []
      const a = actions.find((x) => x.seller_id === id)
      const m = (metrics as { seller_id: string; numbers: Numbers }[]).find((x) => x.seller_id === id)
      return [
        {
          id,
          display_name: s.display_name,
          status: s.status,
          active: a ? { id: a.id, level: a.level, starts_at: iso(a.starts_at), appeal_status: a.appeal_status } : null,
          slipped: m ? metricViews(m.numbers, rules).filter((x) => x.state === "slipped").map((x) => ({ key: x.key as Metric, label: x.label, rate: x.rate, target: x.target })) : [],
        },
      ]
    }),
    count,
    limit,
    offset,
  }
}
