import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/** GET /admin/v1/products/:id/listing: the product's approval status and full decision history. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "title", "status", "seller.id", "seller.display_name", "listing.*", "listing.reviews.*"],
    filters: { id: req.params.id },
  })
  const p = data[0]
  if (!p) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  const listing = p.listing as { reviews?: { at: string }[] } | null
  res.json({
    product: { id: p.id, title: p.title, status: p.status, seller: p.seller ?? null },
    listing: listing
      ? { ...listing, reviews: [...(listing.reviews ?? [])].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()) }
      : null,
  })
}
