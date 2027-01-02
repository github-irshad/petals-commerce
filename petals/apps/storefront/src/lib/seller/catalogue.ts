import "server-only"
import { backend, getSellerToken } from "./session"

/** Shape of GET /seller/v1/catalogue (docs/api/openapi.json). */
export type CatalogueAttribute = {
  code: string
  label: string
  type: "text" | "number" | "boolean" | "select" | "multi_select"
  options: string[] | null
  unit: string | null
  is_required: boolean
  is_variant_axis: boolean
}
export type CatalogueCategory = {
  id: string
  name: string
  /** With its main category: "Women: Bags". */
  label: string
  handle: string
  parent_id: string | null
  attribute_set: { handle: string; name: string; requires_lab_report: boolean; tracks_batches: boolean; min_shelf_life_months: number; attributes: CatalogueAttribute[] } | null
}
export type Catalogue = { categories: CatalogueCategory[]; return_window_days: number | null }

export async function getCatalogue(): Promise<Catalogue | null> {
  const token = await getSellerToken()
  if (!token) return null
  const res = await backend<Catalogue>("/seller/v1/catalogue", { token })
  return res.ok ? res.data : null
}
