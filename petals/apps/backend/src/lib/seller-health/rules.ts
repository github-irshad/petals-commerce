import { z } from "@medusajs/framework/zod"

/*
 * Seller performance rules (#129, PRD success metrics, lifecycles §14).
 * Pure: no database. The daily job, both APIs and the unit tests use these.
 */

export const METRICS = ["order_defect_rate", "replies_in_time", "late_dispatch", "seller_cancellations", "valid_tracking"] as const
export type Metric = (typeof METRICS)[number]

/** `max`: keep the rate at or under the target; `min`: at or over it. */
export const METRIC_INFO: Record<Metric, { label: string; days: 30 | 60; kind: "max" | "min"; help: string }> = {
  order_defect_rate: { label: "Order defect rate", days: 60, kind: "max", help: "Delivered orders returned because the item was damaged, wrong or not as shown." },
  replies_in_time: { label: "Replied within 24 hours", days: 60, kind: "min", help: "Return requests you answered before the time ran out." },
  late_dispatch: { label: "Late dispatch", days: 30, kind: "max", help: "Orders handed over after the dispatch deadline." },
  seller_cancellations: { label: "Cancelled by you", days: 30, kind: "max", help: "Orders you declined, couldn't fulfil or didn't accept in time." },
  valid_tracking: { label: "Valid tracking", days: 30, kind: "min", help: "Shipped orders with a working tracking link or courier updates." },
}

export type Numbers = Record<Metric, { count: number; total: number }>
export const noNumbers = () => Object.fromEntries(METRICS.map((m) => [m, { count: 0, total: 0 }])) as Numbers

const percent = z.number().min(0).max(100)
export const HealthRulesInput = z
  .object({
    targets: z.object(Object.fromEntries(METRICS.map((m) => [m, percent])) as Record<Metric, typeof percent>).strict(),
    // Fewer orders than this say too little: the number is shown but starts nothing.
    min_orders: z.number().int().min(1).max(1000),
    // Days a warning, then a restriction, lasts before the next step.
    restrict_after_days: z.number().int().min(1).max(90),
    pause_after_days: z.number().int().min(1).max(90),
  })
  .strict()
export type HealthRules = z.infer<typeof HealthRulesInput>

export const DEFAULT_RULES: HealthRules = {
  targets: { order_defect_rate: 1, replies_in_time: 90, late_dispatch: 2, seller_cancellations: 2, valid_tracking: 95 },
  min_orders: 10,
  restrict_after_days: 7,
  pause_after_days: 14,
}

/** After our team lifts a step, the daily check starts nothing new for this long: old orders are still in the numbers. */
export const GRACE_DAYS = 30

/** One decimal, or null with nothing to count. */
export const rateOf = ({ count, total }: { count: number; total: number }) => (total ? Math.round((count / total) * 1000) / 10 : null)

export type MetricState = "ok" | "slipped" | "too_few" | "none"
export type MetricView = { key: Metric; label: string; days: number; kind: "max" | "min"; help: string; rate: number | null; count: number; total: number; target: number; state: MetricState }

export function metricViews(numbers: Numbers, rules: HealthRules): MetricView[] {
  return METRICS.map((key) => {
    const n = numbers[key] ?? { count: 0, total: 0 }
    const { label, days, kind, help } = METRIC_INFO[key]
    const rate = rateOf(n)
    const target = rules.targets[key]
    // Compared unrounded, so 2.04% is over 2% even though it shows as 2.0%.
    const exact = n.total ? (n.count / n.total) * 100 : 0
    const out = kind === "max" ? exact > target : exact < target
    const state: MetricState = rate === null ? "none" : !out ? "ok" : n.total < rules.min_orders ? "too_few" : "slipped"
    return { key, label, days, kind, help, rate, count: n.count, total: n.total, target, state }
  })
}

export type Level = "warning" | "restricted" | "paused" | "suspended"
export type ActiveAction = { level: Level; started_by: string; starts_at: Date | string; slipped: Partial<Record<Metric, number>> | null; appeal_status: string | null }
export type Step = { type: "start"; level: Level; reason: string; slipped: Partial<Record<Metric, number>> } | { type: "end"; reason: string }

const DAY_MS = 86_400_000
const sentence = (m: MetricView) => `${m.label} is ${m.rate}% (${m.kind === "max" ? "keep under" : "keep above"} ${m.target}%)`

/** Words the seller sees for a step the daily check takes. */
export function stepReason(level: Level, slipped: MetricView[]) {
  const numbers = `${slipped.map(sentence).join("; ")}.`
  if (level === "warning") return `${numbers} Nothing changes yet, but please fix it.`
  if (level === "restricted") return `${numbers} It hasn't improved since our warning, so you can't add new products until it is back inside its target.`
  return `${numbers} It hasn't improved since your listings were restricted, so your products are hidden and you get no new orders. Send us a short plan to fix it.`
}

/**
 * What the daily check does for one seller, or null for nothing.
 * warning → restricted → paused, one step at a time, each only after its
 * days have passed and only while a number is still out and no better than
 * when the step began. The numbers that caused it being back inside their
 * targets ends a warning or restriction, never just having fewer orders; a pause ends only when our team accepts the seller's plan.
 * Steps our team took, and steps being appealed, are left to our team.
 */
export function nextStep(numbers: Numbers, rules: HealthRules, active: ActiveAction | null, graceUntil: Date | null, now: Date): Step | null {
  const views = metricViews(numbers, rules)
  const slipped = views.filter((m) => m.state === "slipped")
  const rates = Object.fromEntries(slipped.map((m) => [m.key, m.rate])) as Partial<Record<Metric, number>>
  if (!active) {
    if (!slipped.length || (graceUntil && graceUntil > now)) return null
    return { type: "start", level: "warning", reason: stepReason("warning", slipped), slipped: rates }
  }
  if (active.started_by !== "system" || active.level === "paused" || active.level === "suspended") return null
  // What caused the step and isn't settled: only a number inside its target over enough orders is. Fewer orders, or none, settle nothing.
  const open = views.filter((m) => active.slipped?.[m.key] !== undefined && !(m.state === "ok" && m.total >= rules.min_orders))
  if (!slipped.length) {
    return !open.length ? { type: "end", reason: "Your numbers are back inside their targets." } : null
  }
  if (active.appeal_status === "open") return null
  const days = active.level === "warning" ? rules.restrict_after_days : rules.pause_after_days
  if (now.getTime() - new Date(active.starts_at).getTime() < days * DAY_MS) return null
  const worse = slipped.filter((m) => {
    const before = active.slipped?.[m.key]
    return before === undefined || (m.kind === "max" ? m.rate! >= before : m.rate! <= before)
  })
  if (!worse.length) return null
  const level = active.level === "warning" ? "restricted" : "paused"
  // Unsettled causes go along to the next step, so it can't end while one is forgotten.
  const carried = Object.fromEntries(open.map((m) => [m.key, active.slipped![m.key]!])) as Partial<Record<Metric, number>>
  return { type: "start", level, reason: stepReason(level, worse), slipped: { ...carried, ...rates } }
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export const SellerAppeal = z.object({ action_id: z.string().regex(/^sact_[A-Za-z0-9]{1,40}$/), text: z.string().trim().min(20, "Tell us what went wrong and what you'll change.").max(2000) }).strict()
export type SellerAppealType = z.infer<typeof SellerAppeal>

export const AdminSellerHealthQuery = z
  .object({
    // attention: a step is active; appeals: an appeal waits for our team
    view: z.enum(["attention", "appeals", "all"]).default("attention"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
export type AdminSellerHealthQueryType = z.infer<typeof AdminSellerHealthQuery>

export const AdminSellerHealthAction = z.object({ level: z.enum(["warning", "restricted", "paused", "suspended", "lifted"]), reason: z.string().trim().min(5, "Say why; the seller sees it.").max(1000) }).strict()
export type AdminSellerHealthActionType = z.infer<typeof AdminSellerHealthAction>

export const AdminAppealDecision = z.object({ decision: z.enum(["accept", "reject"]), note: z.string().trim().min(5, "Say why; the seller sees it.").max(1000) }).strict()
export type AdminAppealDecisionType = z.infer<typeof AdminAppealDecision>
