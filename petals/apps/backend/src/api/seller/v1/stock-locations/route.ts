import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import SellerStockLocationLink from "../../../../links/seller-stock-location"
import { getSellerContext } from "../../../../lib/seller-context"
import type { SellerListQueryType } from "../validators"

/** GET /seller/v1/stock-locations: the seller's own pickup locations. */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, SellerListQueryType>,
  res: MedusaResponse
) {
  const { sellerId } = await getSellerContext(req)
  const { limit, offset } = req.validatedQuery as SellerListQueryType
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: SellerStockLocationLink.entryPoint,
    fields: ["stock_location.id", "stock_location.name", "stock_location.address.*"],
    filters: { seller_id: sellerId },
    pagination: { skip: offset, take: limit },
  })
  res.json({
    stock_locations: data.map((row: { stock_location: unknown }) => row.stock_location),
    count: metadata?.count ?? data.length,
    limit,
    offset,
  })
}
