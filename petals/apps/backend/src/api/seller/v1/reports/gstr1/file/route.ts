import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { gstr1Csv, operator } from "../../../../../../lib/gst-reports/files"
import { sellerGstr1 } from "../../../../../../lib/gst-reports/load"
import { getSellerContext } from "../../../../../../lib/seller-context"
import type { SellerGstr1FileQueryType } from "../../../validators"

/** GET /seller/v1/reports/gstr1/file?month=2026-12&table=b2b: one GSTR-1 table as CSV (#124). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const { month, table } = req.validatedQuery as SellerGstr1FileQueryType
  const csv = gstr1Csv(await sellerGstr1(req.scope, sellerId, month), table, operator())
  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="gstr1-${month}-${table.replace("_", "-")}.csv"`)
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Cache-Control", "private, no-store")
  res.status(200).send(csv)
}
