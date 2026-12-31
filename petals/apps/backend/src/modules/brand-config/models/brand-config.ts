import { model } from "@medusajs/framework/utils"

/**
 * Per-brand settings (ADR-002). One record per brand, linked 1–1 to the
 * brand's sales channel. Code reads brand behaviour from here, never from
 * hard-coded brand checks. See docs/backend-schema.md §3.1.
 */
const BrandConfig = model.define("brand_config", {
  id: model.id({ prefix: "bcfg" }).primaryKey(),
  handle: model.text().unique(),
  name: model.text(),
  domain: model.text().nullable(),
  // Who runs the shop, shown to shoppers (EC-282, E-Commerce Rules 4(2)); null until entered in admin
  legal_name: model.text().nullable(),
  head_office_address: model.text().nullable(),
  // string[], one postal address each; null = no branches
  branch_addresses: model.json().nullable(),
  // Which storefront theme file to load
  theme_key: model.text(),
  // Default return window; a product can be stricter or not returnable
  return_window_days: model.number().default(7),
  // e.g. non-returnable categories, tag-code rule, batch match for beauty
  return_rules: model.json().nullable(),
  // e.g. rate card reference, weight limit, COD fee
  shipping_rules: model.json().nullable(),
  // { holidays: [{ date, name }] } no dispatch deadlines run on these days (#116, schema DispatchRules)
  dispatch_rules: model.json().nullable(),
  // Brand-level switch; per-order rules in src/lib/cod.ts (#89)
  cod_enabled: model.boolean().default(false),
  // { fee, max_order_total } in ₹ (#89, schema CodRules); null = ₹49 fee, ₹5,000 limit
  cod_rules: model.json().nullable(),
  // Devices a shopper can be signed in on at once (#206); one more ends the oldest
  max_shopper_sessions: model.number().default(5),
  // One service fact on the shop's announcement bar (#142); null = a default from the return window
  announcement: model.text().nullable(),
  // Homepage words and photos (#94), edited in admin; null fields use the shop's default copy
  homepage: model.json().nullable(),
  support_email: model.text().nullable(),
  support_phone: model.text().nullable(),
  // WhatsApp chat number for shoppers (#93), +91 and 10 digits; null hides the WhatsApp link
  support_whatsapp: model.text().nullable(),
  // { name, email, address, designation?, phone? }: legally required, shown on the grievance page
  grievance_officer: model.json().nullable(),
  // Template ids per event and channel
  notification_templates: model.json().nullable(),
})

export default BrandConfig
