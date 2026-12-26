import type { Standard } from "@lib/seller/performance"
import { clx } from "@modules/ui/components/clx"

/**
 * Bar with a mark at the target. "Keep under" metrics are drawn on a scale of
 * twice the target, so the mark sits in the middle; "keep above" ones on 0–100%.
 */
export function MetricBar({ m }: { m: Standard }) {
  const scale = m.kind === "max" ? Math.max(m.target * 2, 0.1) : 100
  const at = (v: number) => `${Math.min(100, (v / scale) * 100)}%`
  return (
    <div aria-hidden="true" className="relative h-1.5 bg-surface-200">
      {m.rate !== null && <div className={clx("h-1.5", m.state === "slipped" ? "bg-error" : m.state === "ok" ? "bg-success" : "bg-line-strong")} style={{ width: at(m.rate) }} />}
      <span className="absolute -top-1 h-3.5 w-0.5 bg-ink" style={{ left: at(m.target) }} />
    </div>
  )
}

export const targetText = (m: Standard) => `Keep ${m.kind === "max" ? "under" : "above"} ${m.target}%.`
export const rateText = (m: Standard) => (m.rate === null ? "Nothing to count yet" : `${m.rate}%`)
