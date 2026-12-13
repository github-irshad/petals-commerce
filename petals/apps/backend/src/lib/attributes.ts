import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

export type AttributeType = "text" | "number" | "boolean" | "select" | "multi_select"

export type AttributeDef = {
  id: string
  code: string
  label: string
  type: AttributeType
  options: string[] | null
  unit: string | null
  is_required: boolean
  is_filterable: boolean
  is_variant_axis: boolean
  rank: number
}

export type ResolvedAttributeSet = {
  id: string
  handle: string
  name: string
  requires_lab_report: boolean
  tracks_batches: boolean
  min_shelf_life_months: number
  attributes: AttributeDef[]
}

type CategoryRow = {
  id: string
  parent_category_id: string | null
  attribute_set?: (Omit<ResolvedAttributeSet, "attributes"> & { attributes?: AttributeDef[] }) | null
}

const MAX_DEPTH = 6

/**
 * The attribute set for a category: its own, or the nearest parent's.
 * Returns null when no category up the tree has one.
 */
export async function getAttributeSetForCategory(
  container: MedusaContainer,
  categoryId: string
): Promise<ResolvedAttributeSet | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  let currentId: string | null = categoryId
  for (let depth = 0; currentId && depth < MAX_DEPTH; depth++) {
    const { data } = await query.graph({
      entity: "product_category",
      fields: [
        "id",
        "parent_category_id",
        "attribute_set.id",
        "attribute_set.handle",
        "attribute_set.name",
        "attribute_set.requires_lab_report",
        "attribute_set.tracks_batches",
        "attribute_set.min_shelf_life_months",
        "attribute_set.attributes.*",
      ],
      filters: { id: currentId },
    })
    const row = data[0] as unknown as CategoryRow | undefined
    if (!row) {
      return null
    }
    if (row.attribute_set) {
      return {
        id: row.attribute_set.id,
        handle: row.attribute_set.handle,
        name: row.attribute_set.name,
        requires_lab_report: !!row.attribute_set.requires_lab_report,
        tracks_batches: !!(row.attribute_set as { tracks_batches?: boolean }).tracks_batches,
        min_shelf_life_months: Number((row.attribute_set as { min_shelf_life_months?: number }).min_shelf_life_months ?? 6),
        attributes: [...(row.attribute_set.attributes ?? [])].sort((a, b) => a.rank - b.rank),
      }
    }
    currentId = row.parent_category_id
  }
  return null
}

/** The set for a product, from its first category that has one. */
export async function getAttributeSetForProduct(
  container: MedusaContainer,
  productId: string
): Promise<ResolvedAttributeSet | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "categories.id"],
    filters: { id: productId },
  })
  if (!data[0]) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  }
  for (const category of data[0].categories ?? []) {
    if (!category) continue
    const set = await getAttributeSetForCategory(container, category.id)
    if (set) {
      return set
    }
  }
  return null
}

function schemaFor(attribute: AttributeDef) {
  const options = attribute.options ?? []
  switch (attribute.type) {
    case "number":
      return z.number().finite().min(0)
    case "boolean":
      return z.boolean()
    case "select":
      return options.length ? z.enum(options as [string, ...string[]]) : z.string().trim().min(1)
    case "multi_select":
      return z
        .array(options.length ? z.enum(options as [string, ...string[]]) : z.string().trim().min(1))
        .min(1)
        .max(20)
    case "text":
    default:
      return z.string().trim().min(1).max(500)
  }
}

/**
 * A strict Zod schema for a product's attribute values, built from the set.
 * Variant-axis attributes (size, shade, volume) are product options, not values.
 */
export function buildAttributeSchema(attributes: AttributeDef[]) {
  const shape: Record<string, z.ZodTypeAny> = {}
  for (const attribute of attributes) {
    if (attribute.is_variant_axis) continue
    const base = schemaFor(attribute)
    shape[attribute.code] = attribute.is_required ? base : base.optional()
  }
  return z.object(shape).strict()
}

export type ProductAttributeValue = {
  code: string
  label: string
  type: AttributeType
  unit: string | null
  value: unknown
}

/** A product's stored values, in the set's order, with labels. */
export async function getProductAttributeValues(
  container: MedusaContainer,
  productId: string,
  set: ResolvedAttributeSet | null
): Promise<ProductAttributeValue[]> {
  if (!set) {
    return []
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "attribute_values.attribute_id", "attribute_values.value"],
    filters: { id: productId },
  })
  const rows = ((data[0] as unknown as {
    attribute_values?: { attribute_id: string; value: unknown }[]
  })?.attribute_values ?? []).filter(Boolean)
  const byAttribute = new Map(rows.map((r) => [r.attribute_id, r.value]))
  return set.attributes
    .filter((a) => !a.is_variant_axis && byAttribute.has(a.id))
    .map((a) => ({ code: a.code, label: a.label, type: a.type, unit: a.unit, value: byAttribute.get(a.id) }))
}
