/**
 * Demo fashion catalogue for Selected by Mike (board #27). Development only.
 *
 *   npx medusa exec ./src/scripts/seed-sbm-demo.ts
 *
 * Needs the setup migration scripts (India region, SBM sales channel, catalogue
 * structure) to have run. Products belong to the "Demo seller", carry
 * metadata.demo = true and use handles starting with "sbm-demo-", so they are
 * easy to find and delete. Re-running skips products that already exist.
 * DEMO_COPIES=35 makes 35 of each (about 500 products) for the load test (#51).
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { ensureDemoSeller } from "../lib/demo-seller"
import { SBM } from "../lib/sbm-channel"
import { setProductAttributesWorkflow } from "../workflows/set-product-attributes"
import { saveProductCurationWorkflow } from "../workflows/product-curation"

type DemoProduct = {
  handle: string
  title: string
  /** One sub-category, or several for an item for everyone. */
  category: string
  /** GST product type (Apparel, Footwear, Fabrics) or none for the 18% default */
  type?: "Apparel" | "Footwear" | "Fabrics"
  price: number
  axis: { title: string; values: string[] }
  attributes: Record<string, string | number | boolean | string[]>
  description: string
}

/** Demo Mike's picks for the homepage (#143), with his one-line reason. */
const PICKS: Record<string, string> = {
  "leather-tote": "The one tote you'll actually keep.",
  "handloom-cotton-kurta": "Hand-woven in Kerala; softer with every wash.",
  "leather-kolhapuri": "Real leather, made by hand in Kolhapur.",
  "kumkumadi-face-oil": "A few drops at night; skin looks rested by morning.",
}

const DEMO: DemoProduct[] = [
  { handle: "handloom-cotton-kurta", title: "Handloom cotton kurta", category: "mens-ethnic-wear", type: "Apparel", price: 2100, axis: { title: "Size", values: ["S", "M", "L", "XL"] }, attributes: { fabric: "Cotton", fit: "Regular", sleeve: "Full", care: "Hand wash cold, dry in shade" }, description: "Woven on a pit loom in Balaramapuram. Soft, breathable, gets better with every wash." },
  { handle: "linen-overshirt", title: "Linen overshirt", category: "mens-clothing", type: "Apparel", price: 3490, axis: { title: "Size", values: ["M", "L", "XL"] }, attributes: { fabric: "Linen", fit: "Relaxed", sleeve: "Full" }, description: "Heavy linen with horn buttons. Wear it open over a tee or buttoned on its own." },
  { handle: "block-print-dress", title: "Block-print cotton dress", category: "womens-clothing", type: "Apparel", price: 2450, axis: { title: "Size", values: ["XS", "S", "M", "L"] }, attributes: { fabric: "Cotton", fit: "Relaxed", sleeve: "Three-quarter", care: "Hand wash separately" }, description: "Hand block-printed in Bagru with natural dyes. Pockets, of course." },
  { handle: "silk-blend-kurta-set", title: "Silk blend kurta set", category: "womens-ethnic-wear", type: "Apparel", price: 5990, axis: { title: "Size", values: ["S", "M", "L"] }, attributes: { fabric: "Silk", fit: "Regular", sleeve: "Three-quarter", care: "Dry clean only" }, description: "Kurta, pants and dupatta in a soft silk blend with zari edging." },
  { handle: "kasavu-set-mundu", title: "Kasavu set mundu", category: "womens-ethnic-wear", type: "Apparel", price: 2800, axis: { title: "Size", values: ["Free size"] }, attributes: { fabric: "Cotton", care: "Hand wash, starch lightly" }, description: "Classic Kerala off-white with a gold kasavu border." },
  { handle: "chanderi-saree-fabric", title: "Chanderi silk saree", category: "fabrics", type: "Fabrics", price: 4200, axis: { title: "Colour", values: ["Ivory", "Rose"] }, attributes: { fabric: "Chanderi", weave: "Handloom", length_m: 5.5, width_cm: 112, blouse_piece: true }, description: "Featherlight Chanderi with a small buti all over. Blouse piece included." },
  { handle: "cotton-dress-material", title: "Handloom cotton dress material", category: "fabrics", type: "Fabrics", price: 1650, axis: { title: "Colour", values: ["Indigo", "Mustard"] }, attributes: { fabric: "Cotton", weave: "Handloom", length_m: 2.5, width_cm: 110, blouse_piece: false }, description: "Enough for a kurta. Pre-washed, so it won't shrink on you." },
  { handle: "leather-kolhapuri", title: "Leather Kolhapuri chappal", category: "footwear", type: "Footwear", price: 1890, axis: { title: "Size", values: ["UK 6", "UK 7", "UK 8", "UK 9"] }, attributes: { suitable_for: ["Women", "Men"], upper_material: "Leather", sole_material: "Leather", closure: "Slip-on" }, description: "Vegetable-tanned leather, hand-stitched in Kolhapur. Softens with wear." },
  { handle: "suede-loafers", title: "Suede loafers", category: "footwear", type: "Footwear", price: 3990, axis: { title: "Size", values: ["UK 7", "UK 8", "UK 9", "UK 10"] }, attributes: { suitable_for: ["Men"], upper_material: "Suede", sole_material: "Rubber", closure: "Slip-on" }, description: "Unlined suede with a grippy rubber sole for Indian roads." },
  { handle: "leather-tote", title: "Full-grain leather tote", category: "bags", price: 6490, axis: { title: "Colour", values: ["Tan", "Black"] }, attributes: { suitable_for: ["Women"], material: "Leather", closure: "Magnetic", dimensions: "38 × 12 × 30", compartments: 3 }, description: "The one leather tote you'll actually keep. Hand-stitched handles." },
  { handle: "jute-shopper", title: "Jute shopper", category: "bags", price: 890, axis: { title: "Colour", values: ["Natural"] }, attributes: { suitable_for: ["Women", "Men"], material: "Jute", closure: "Open", dimensions: "40 × 15 × 35", compartments: 1 }, description: "Sturdy everyday bag with cotton-lined handles." },
  { handle: "leather-belt", title: "Leather belt", category: "accessories", price: 1290, axis: { title: "Colour", values: ["Tan", "Brown"] }, attributes: { suitable_for: ["Women", "Men"], type: "Belt", material: "Full-grain leather, brass buckle" }, description: "Cut from a single strip of leather. Brass buckle that won't flake." },
  { handle: "kumkumadi-face-oil", title: "Kumkumadi face oil", category: "skin-care", price: 1450, axis: { title: "Size", values: ["30 ml"] }, attributes: { skin_type: ["Dry", "Normal"], concern: ["Dullness", "Pigmentation"], key_ingredients: "Saffron, sandalwood, vetiver" }, description: "An Ayurvedic night oil. A few drops on damp skin." },
  { handle: "bhringraj-hair-oil", title: "Bhringraj hair oil", category: "hair-care", price: 650, axis: { title: "Size", values: ["100 ml"] }, attributes: { hair_type: ["Straight", "Wavy", "Curly"], concern: ["Hair fall", "Dryness"], key_ingredients: "Bhringraj, amla, coconut oil" }, description: "Warm a little and massage into the scalp before washing." },
]

const COPIES = Math.min(Math.max(Number(process.env.DEMO_COPIES) || 1, 1), 200)
const ALL: DemoProduct[] = Array.from({ length: COPIES }, (_, i) =>
  DEMO.map((p) => (i ? { ...p, handle: `${p.handle}-${i + 1}`, title: `${p.title} ${i + 1}` } : p))
).flat()

export default async function seedSbmDemo({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const [{ data: channels }, { data: categories }, { data: types }, { data: profiles }, { data: existing }] =
    await Promise.all([
      query.graph({ entity: "sales_channel", fields: ["id"], filters: { name: SBM.salesChannel.name } }),
      query.graph({ entity: "product_category", fields: ["id", "handle"], filters: { handle: [...new Set(DEMO.map((p) => p.category))] } }),
      query.graph({ entity: "product_type", fields: ["id", "value"], filters: { value: ["Apparel", "Footwear", "Fabrics"] } }),
      query.graph({ entity: "shipping_profile", fields: ["id"], filters: { type: "default" } }),
      query.graph({ entity: "product", fields: ["handle"], filters: { handle: ALL.map((p) => `sbm-demo-${p.handle}`) } }),
    ])

  if (!channels[0] || !categories.length || !profiles[0]) {
    throw new Error("Run `npx medusa db:migrate` first: the SBM channel, categories or shipping profile are missing.")
  }

  const sellerId = await ensureDemoSeller(container)
  const categoryId = new Map(categories.map((c) => [c.handle, c.id]))
  const typeId = new Map(types.map((t) => [t.value, t.id]))
  const done = new Set(existing.map((p) => p.handle))
  const todo = ALL.filter((p) => !done.has(`sbm-demo-${p.handle}`))

  for (const demo of todo) {
    const { result } = await createProductsWorkflow(container).run({
      input: {
        additional_data: { seller_id: sellerId },
        products: [
          {
            title: demo.title,
            handle: `sbm-demo-${demo.handle}`,
            description: demo.description,
            status: ProductStatus.PUBLISHED,
            metadata: { demo: true },
            type_id: demo.type ? typeId.get(demo.type) : undefined,
            category_ids: [categoryId.get(demo.category)!],
            shipping_profile_id: profiles[0].id,
            sales_channels: [{ id: channels[0].id }],
            options: [{ title: demo.axis.title, values: demo.axis.values }],
            variants: demo.axis.values.map((value) => ({
              title: value,
              options: { [demo.axis.title]: value },
              manage_inventory: false,
              prices: [{ currency_code: "inr", amount: demo.price }],
            })),
          },
        ],
      },
    })
    await setProductAttributesWorkflow(container).run({
      input: { product_id: result[0].id, values: demo.attributes },
    })
  }

  // Mike's picks, for products that aren't curated yet.
  const { data: products } = await query.graph({
    entity: "product",
    fields: ["id", "handle", "product_curation.id"],
    filters: { handle: Object.keys(PICKS).map((h) => `sbm-demo-${h}`) },
  })
  let picked = 0
  for (const p of products as { id: string; handle: string; product_curation?: { id: string } | null }[]) {
    if (p.product_curation) continue
    await saveProductCurationWorkflow(container).run({
      input: { product_id: p.id, curation: { is_mikes_pick: true, why_picked: PICKS[p.handle.replace(/^sbm-demo-/, "")] } },
    })
    picked++
  }

  logger.info(`Demo catalogue: created ${todo.length}, skipped ${ALL.length - todo.length}, Mike's picks set on ${picked}.`)
}
