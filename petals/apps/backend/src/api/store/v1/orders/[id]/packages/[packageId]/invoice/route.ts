import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ownPackage } from "../../../../../../../../lib/order-care/package"
import { sendInvoicePdf } from "../../../../../../../../lib/invoicing/http"

/**
 * GET /store/v1/orders/:id/packages/:packageId/invoice (#90): the package's
 * GST invoice as a PDF, for the shopper who placed the order only. Someone
 * else's order or package, or no invoice yet: 404.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const pkg = await ownPackage(req.scope, req.auth_context?.actor_id, req.params.id, req.params.packageId)
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  await sendInvoicePdf(req.scope, pkg.order_id, res)
}
