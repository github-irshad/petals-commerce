import type { AttributeType } from "./attributes"

/**
 * The launch catalogue structure (PRD §4): categories and the attribute set
 * each one uses. This is only the seed; after setup, sets and attributes are
 * data, edited in admin, never hard-coded in product logic.
 */
type AttributeSeed = {
  code: string
  label: string
  type: AttributeType
  options?: string[]
  unit?: string
  is_required?: boolean
  is_filterable?: boolean
  is_variant_axis?: boolean
}

export type AttributeSetSeed = { handle: string; name: string; requires_lab_report?: boolean; tracks_batches?: boolean; attributes: AttributeSeed[] }

const SIZES_APPAREL = ["XS", "S", "M", "L", "XL", "XXL"]
const SIZES_FOOTWEAR = ["UK 3", "UK 4", "UK 5", "UK 6", "UK 7", "UK 8", "UK 9", "UK 10", "UK 11", "UK 12"]

/** The field that says who a product is for, in categories shared by women and men (EC-343). */
export const SUITABLE_FOR = "suitable_for"
/** The main categories a shared category is listed under, with the answer that puts a product there. */
export const AUDIENCES: Record<string, string> = { "womens-wear": "Women", "mens-wear": "Men" }
const suitableFor: AttributeSeed = { code: SUITABLE_FOR, label: "Suitable for", type: "multi_select", options: Object.values(AUDIENCES), is_required: true, is_filterable: true }

export const ATTRIBUTE_SETS: AttributeSetSeed[] = [
  {
    handle: "apparel",
    name: "Apparel",
    attributes: [
      { code: "size", label: "Size", type: "select", options: SIZES_APPAREL, is_variant_axis: true, is_filterable: true },
      { code: "colour", label: "Colour", type: "text", is_variant_axis: true, is_filterable: true },
      { code: "fabric", label: "Fabric", type: "select", options: ["Cotton", "Linen", "Silk", "Wool", "Denim", "Rayon", "Khadi", "Polyester blend"], is_required: true, is_filterable: true },
      { code: "fit", label: "Fit", type: "select", options: ["Slim", "Regular", "Relaxed", "Oversized"], is_filterable: true },
      { code: "sleeve", label: "Sleeve", type: "select", options: ["Sleeveless", "Short", "Three-quarter", "Full"] },
      { code: "care", label: "Care", type: "text" },
    ],
  },
  {
    handle: "footwear",
    name: "Footwear",
    attributes: [
      suitableFor,
      { code: "size", label: "Size", type: "select", options: SIZES_FOOTWEAR, is_variant_axis: true, is_filterable: true },
      { code: "colour", label: "Colour", type: "text", is_variant_axis: true, is_filterable: true },
      { code: "upper_material", label: "Upper", type: "select", options: ["Leather", "Suede", "Canvas", "Synthetic", "Fabric"], is_required: true, is_filterable: true },
      { code: "sole_material", label: "Sole", type: "select", options: ["Rubber", "Leather", "TPR", "EVA"] },
      { code: "closure", label: "Closure", type: "select", options: ["Lace-up", "Slip-on", "Buckle", "Velcro", "Zip"], is_filterable: true },
    ],
  },
  {
    handle: "bags",
    name: "Bags",
    attributes: [
      suitableFor,
      { code: "colour", label: "Colour", type: "text", is_variant_axis: true, is_filterable: true },
      { code: "material", label: "Material", type: "select", options: ["Leather", "Canvas", "Jute", "Cotton", "Synthetic"], is_required: true, is_filterable: true },
      { code: "closure", label: "Closure", type: "select", options: ["Zip", "Magnetic", "Button", "Drawstring", "Open"] },
      { code: "dimensions", label: "Size (L × W × H)", type: "text", unit: "cm" },
      { code: "compartments", label: "Compartments", type: "number" },
    ],
  },
  {
    handle: "fabrics",
    name: "Fabrics",
    attributes: [
      { code: "colour", label: "Colour", type: "text", is_variant_axis: true, is_filterable: true },
      { code: "fabric", label: "Fabric", type: "select", options: ["Cotton", "Silk", "Linen", "Chanderi", "Georgette", "Crepe", "Khadi"], is_required: true, is_filterable: true },
      { code: "weave", label: "Weave", type: "select", options: ["Handloom", "Powerloom", "Printed", "Embroidered"], is_filterable: true },
      { code: "length_m", label: "Length", type: "number", unit: "m", is_required: true },
      { code: "width_cm", label: "Width", type: "number", unit: "cm" },
      { code: "blouse_piece", label: "Blouse piece included", type: "boolean" },
    ],
  },
  {
    handle: "accessories",
    name: "Accessories",
    attributes: [
      suitableFor,
      { code: "colour", label: "Colour", type: "text", is_variant_axis: true, is_filterable: true },
      { code: "type", label: "Type", type: "select", options: ["Belt", "Wallet", "Watch", "Sunglasses", "Jewellery", "Scarf", "Cap"], is_required: true, is_filterable: true },
      { code: "material", label: "Material", type: "text" },
    ],
  },
  {
    handle: "skin-care",
    name: "Skin care",
    requires_lab_report: true,
    tracks_batches: true,
    attributes: [
      { code: "volume", label: "Size", type: "text", is_variant_axis: true },
      { code: "skin_type", label: "Skin type", type: "multi_select", options: ["Dry", "Oily", "Combination", "Normal", "Sensitive"], is_required: true, is_filterable: true },
      { code: "concern", label: "Concern", type: "multi_select", options: ["Acne", "Pigmentation", "Dryness", "Ageing", "Dullness", "Sun protection"], is_filterable: true },
      { code: "key_ingredients", label: "Key ingredients", type: "text", is_required: true },
    ],
  },
  {
    handle: "hair-care",
    name: "Hair care",
    requires_lab_report: true,
    tracks_batches: true,
    attributes: [
      { code: "volume", label: "Size", type: "text", is_variant_axis: true },
      { code: "hair_type", label: "Hair type", type: "multi_select", options: ["Straight", "Wavy", "Curly", "Coily"], is_required: true, is_filterable: true },
      { code: "concern", label: "Concern", type: "multi_select", options: ["Hair fall", "Dandruff", "Frizz", "Dryness", "Colour care"], is_filterable: true },
      { code: "key_ingredients", label: "Key ingredients", type: "text", is_required: true },
    ],
  },
]

/** `attributeSet` is missing for a main category: products go in its sub-categories. */
export type CategorySeed = { handle: string; name: string; attributeSet?: string; parent?: string }

/**
 * Three main categories and their sub-categories (EC-334), in menu order,
 * parents first. Footwear, bags and accessories have no parent: the menus
 * list them under Women and Men, by who each product suits (EC-343).
 */
export const CATEGORIES: CategorySeed[] = [
  { handle: "womens-wear", name: "Women" },
  { handle: "mens-wear", name: "Men" },
  { handle: "hair-and-skin", name: "Hair and skin" },
  { handle: "footwear", name: "Footwear", attributeSet: "footwear" },
  { handle: "bags", name: "Bags", attributeSet: "bags" },
  { handle: "accessories", name: "Accessories", attributeSet: "accessories" },
  ...[
    { parent: "womens-wear", prefix: "womens" },
    { parent: "mens-wear", prefix: "mens" },
  ].flatMap(({ parent, prefix }) => [
    { handle: `${prefix}-clothing`, name: "Clothing", attributeSet: "apparel", parent },
    { handle: `${prefix}-ethnic-wear`, name: "Ethnic wear", attributeSet: "apparel", parent },
  ]),
  { handle: "fabrics", name: "Fabrics", attributeSet: "fabrics", parent: "womens-ethnic-wear" },
  { handle: "hair-care", name: "Hair care", attributeSet: "hair-care", parent: "hair-and-skin" },
  { handle: "skin-care", name: "Skin care", attributeSet: "skin-care", parent: "hair-and-skin" },
]
