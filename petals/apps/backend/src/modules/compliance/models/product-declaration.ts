import { model } from "@medusajs/framework/utils"

/**
 * The Legal Metrology declarations for a packaged product (board #29):
 * the label details an e-commerce site must show (Packaged Commodities
 * Rules, rule 6(1), 6(10) and 6(10A) for country of origin). One per
 * product, linked 1–1. MRP is per variant ({ [variant_id]: rupees }).
 */
const ProductDeclaration = model
  .define("product_declaration", {
    id: model.id({ prefix: "pdec" }).primaryKey(),
    // Common or generic name, e.g. "Cotton saree"
    generic_name: model.text().nullable(),
    // { name, address }
    manufacturer: model.json().nullable(),
    packer: model.json().nullable(),
    // Required when the country of origin isn't India
    importer: model.json().nullable(),
    // ISO 3166-1 alpha-2, e.g. "IN"
    country_of_origin: model.text().nullable(),
    // { value, unit }, e.g. { value: 1, unit: "piece" }
    net_quantity: model.json().nullable(),
    // { [variant_id]: MRP in ₹, all taxes included }
    mrp: model.json().nullable(),
    // { name, phone, email, address }
    consumer_care: model.json().nullable(),
    // "YYYY-MM"; kept for the label and invoices, not required online
    manufactured_on: model.text().nullable(),
    // e.g. "Length 6.3 m, width 1.2 m" where size matters
    dimensions: model.text().nullable(),
    // Warranty or guarantee in the seller's words, or "No warranty" (EC-285); null = not said yet
    warranty: model.text().nullable(),
  })

export default ProductDeclaration
