import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { sendPdf } from "../../../../../../lib/invoicing/http"
import { packageLabelPdf } from "../../../../../../lib/shipping/packing"

/** GET /seller/v1/orders/:id/documents: the label and GST invoice to print, as one PDF (#115). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const { pdf, number } = await packageLabelPdf(req.scope, sellerId, req.params.id)
  sendPdf(res, `label-${number}`, pdf)
}
