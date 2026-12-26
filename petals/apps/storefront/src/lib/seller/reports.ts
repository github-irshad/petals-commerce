import "server-only"
import { backend, getSellerToken } from "./session"

/** Shape of GET /seller/v1/reports/gstr1 (docs/api/openapi.json, #124). */
export type Gstr1Table = "lines" | "b2b" | "b2cl" | "b2cs" | "exemp" | "cdnr" | "cdnur" | "hsn_b2b" | "hsn_b2c" | "docs" | "eco"
export type Gstr1Summary = {
  month: string
  totals: { taxable_value: number; igst: number; cgst: number; sgst: number; invoices: number; credit_notes: number }
  rows: Record<Gstr1Table, number>
  checks: { name: "b2b" | "b2c"; ok: boolean }[]
  missing_hsn: number
  operator_gstin: string | null
}

export async function getGstr1(month: string): Promise<{ state: "ok"; report: Gstr1Summary } | { state: "expired" } | { state: "error"; message: string }> {
  const token = await getSellerToken()
  if (!token) return { state: "expired" }
  const res = await backend<{ report: Gstr1Summary }>(`/seller/v1/reports/gstr1?month=${month}`, { token, timeoutMs: 30_000 })
  if (res.ok) return { state: "ok", report: res.data.report }
  return res.status === 401 ? { state: "expired" } : { state: "error", message: res.message }
}

const name = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })

/** This month and the 23 before it (India time), newest first; never before the marketplace opened. */
export function reportMonths(now = new Date()): { value: string; label: string }[] {
  const [y, m] = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).split("-").map(Number)
  return Array.from({ length: 24 }, (_, n) => {
    const d = new Date(Date.UTC(y, m - 1 - n, 1))
    const value = d.toISOString().slice(0, 7)
    return { value, label: name(d.getUTCFullYear(), d.getUTCMonth() + 1) }
  }).filter((x, n) => n < 2 || x.value >= "2026-12")
}

/** "11 Jan": the day a monthly return for `month` is due. */
export function dueDay(month: string, day: number): string {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m, day)).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })
}
