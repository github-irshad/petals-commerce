import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SELLER_MODULE } from "../../../../modules/seller"
import type SellerModuleService from "../../../../modules/seller/service"
import { createSellerWorkflow } from "../../../../workflows/create-seller"
import type { AdminCreateSellerType, AdminListQueryType } from "./validators"

/** GET /admin/v1/sellers (paginated) */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, AdminListQueryType>,
  res: MedusaResponse
) {
  const { q, limit, offset } = req.validatedQuery as AdminListQueryType
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const [rows, count] = await sellers.listAndCountSellers(
    q ? { $or: [{ display_name: { $ilike: `%${q}%` } }, { handle: { $ilike: `%${q}%` } }] } : {},
    { skip: offset, take: limit, order: { created_at: "DESC" } }
  )
  res.json({ sellers: rows, count, limit, offset })
}

/** POST /admin/v1/sellers */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminCreateSellerType>,
  res: MedusaResponse
) {
  const { result } = await createSellerWorkflow(req.scope).run({ input: req.validatedBody })
  res.status(201).json({ seller: result })
}
