import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ownPackage } from "../../../../../../../../lib/order-care/package"
import { RETURN_LABEL, type CreateReturnInput, type ReturnStatus } from "../../../../../../../../lib/order-care/returns"
import { createPackageReturnWorkflow } from "../../../../../../../../workflows/create-package-return"

/**
 * POST /store/v1/orders/:id/packages/:packageId/returns (#45): ask to return
 * items of a delivered package. Approved at once when eligible (team review
 * for some accounts). Not the owner's: 404; window closed, nothing
 * returnable, missing photos or UPI ID: 400 with a message for the shopper.
 */
export async function POST(req: AuthenticatedMedusaRequest<CreateReturnInput>, res: MedusaResponse) {
  const customerId = req.auth_context.actor_id
  const pkg = await ownPackage(req.scope, customerId, req.params.id, req.params.packageId)
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  const { result } = await createPackageReturnWorkflow(req.scope).run({ input: { order_id: pkg.order_id, customer_id: customerId, input: req.validatedBody as CreateReturnInput } })
  res.json({ return: { id: result.id, status: result.status, label: RETURN_LABEL[result.status as ReturnStatus] } })
}
