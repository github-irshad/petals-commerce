import "server-only"
import { load } from "./settings"

/** Shape of GET /seller/v1/performance (docs/api/openapi.json, #129). */
export type MetricState = "ok" | "slipped" | "too_few" | "none"
export type Standard = { key: string; label: string; days: number; kind: "max" | "min"; rate: number | null; target: number; state: MetricState }
export type PerformanceMetric = Standard & { help: string; count: number; total: number }
export type PerformanceStep = {
  id: string
  level: "warning" | "restricted" | "paused" | "suspended"
  reason: string
  starts_at: string
  ended_at: string | null
  ended_reason: string | null
  appeal: { status: "open" | "accepted" | "rejected"; text: string; sent_at: string; note: string | null } | null
  can_appeal: boolean
}
export type Performance = {
  computed_at: string
  health: "good" | "slipping" | "warning" | "restricted" | "paused" | "suspended"
  min_orders: number
  metrics: PerformanceMetric[]
  active: PerformanceStep | null
  history: PerformanceStep[]
  can_edit: boolean
}

export const getPerformance = () => load("/seller/v1/performance", (r: { performance: Performance }) => r.performance)
