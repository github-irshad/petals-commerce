import type { PackageStatus } from "@lib/data/my-orders"

/** Badge colours per package status (design canvas "Account" orders). */
export const BADGE: Record<PackageStatus, string> = {
  placed: "bg-ink text-surface-100",
  accepted: "bg-ink text-surface-100",
  packed: "bg-ink text-surface-100",
  shipped: "bg-ink text-surface-100",
  delivered: "bg-[#e3eee6] text-[#2f6b45]",
  return_requested: "bg-surface-200 text-ink",
  returned: "bg-surface-200 text-ink",
  cancelled: "bg-[#f4e3e0] text-[#a33a2e]",
  // Courier steps (#91)
  out_for_delivery: "bg-ink text-surface-100",
  delivery_failed: "bg-surface-200 text-cognac",
  rto: "bg-surface-200 text-cognac",
  rto_delivered: "bg-surface-200 text-ink",
  lost_or_damaged: "bg-[#f4e3e0] text-[#a33a2e]",
}

/** "23 Dec 2026" from an ISO time, in India time. */
export const dateIn = (iso: string | null | undefined, year = true) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "Asia/Kolkata" }) : ""

/** "26 Dec" from an IST calendar date (yyyy-mm-dd). */
export const dayIn = (ymd: string | null | undefined) =>
  ymd ? new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) : ""
