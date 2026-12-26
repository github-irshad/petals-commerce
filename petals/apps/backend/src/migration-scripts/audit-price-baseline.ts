import type { ExecArgs } from "@medusajs/framework/types"
import { syncAllPrices } from "../lib/audit/record"

/**
 * Remembers today's prices for the audit trail (#49), so the first change
 * after this release already has its old price. Safe to run again.
 */
export default async function auditPriceBaseline({ container }: ExecArgs) {
  await syncAllPrices(container, { grace: 0 })
}
