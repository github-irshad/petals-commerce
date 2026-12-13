import { model } from "@medusajs/framework/utils"

/**
 * The maker's brand a product is sold under (board #204), e.g. "Fabindia".
 * Products keep their own brand names: we curate, never rebrand (CLAUDE.md).
 * One row per brand, shared by its products, so "FabIndia" and "Fabindia"
 * are the same brand (matched by handle). Not to be confused with our
 * storefront brands (brand_config).
 */
const ProductBrand = model.define("product_brand", {
  id: model.id({ prefix: "pbr" }).primaryKey(),
  name: model.text(),
  // Lowercase slug of the name, e.g. "fabindia"; the filter key
  handle: model.text().unique(),
})

export default ProductBrand
