import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { gstr1Counts, operator } from "../../../../../lib/gst-reports/files"
import { sellerGstr1 } from "../../../../../lib/gst-reports/load"
import { getSellerContext } from "../../../../../lib/seller-context"
import type { SellerGstr1QueryType } from "../../validators"

/** GET /seller/v1/reports/gstr1?month=2026-12: totals, the HSN check and which tables have rows (#124). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const { month } = req.validatedQuery as SellerGstr1QueryType
  const r = await sellerGstr1(req.scope, sellerId, month)
  res.setHeader("Cache-Control", "private, no-store")
  res.json({ report: { month: r.month, totals: r.totals, rows: gstr1Counts(r), checks: r.checks, missing_hsn: r.missing_hsn, operator_gstin: operator().gstin || null } })
}
