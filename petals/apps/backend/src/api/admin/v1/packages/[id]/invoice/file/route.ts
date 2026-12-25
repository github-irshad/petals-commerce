import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { sendInvoicePdf } from "../../../../../../../lib/invoicing/http"

/** GET /admin/v1/packages/:id/invoice/file (#90): the package's GST invoice PDF, for our team. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!/^order_[A-Za-z0-9]{1,60}$/.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not a package of a grouped order.")
  await sendInvoicePdf(req.scope, req.params.id, res)
}
