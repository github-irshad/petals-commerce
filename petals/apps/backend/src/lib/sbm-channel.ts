/**
 * The Selected by Mike brand on the shared engine (ADR-002): its sales channel,
 * the publishable key the storefront uses, and the default India stock
 * location with a delivery zone. Seller pickup locations come with the
 * seller model (board #96); this location is the platform default.
 */
export const SBM = {
  salesChannel: {
    name: "Selected by Mike",
    description: "Selected by Mike storefront (selectedbymike.in)",
  },
  publishableKeyTitle: "Selected by Mike storefront",
  stockLocation: {
    name: "Selected by Mike – India",
    address: { address_1: "", city: "Kochi", province: "in-kl", country_code: "IN" },
  },
  fulfillmentSetName: "Selected by Mike – India delivery",
  serviceZoneName: "India",
  // Flat placeholder made by sales-channel-sbm; sbm-delivery-option replaces it with
  // the calculated per-seller charge (#40, ADR-006). `amount` is used only by that placeholder.
  standardShipping: { name: "Standard delivery", amount: 99, code: "standard" },
} as const

/**
 * Starting brand settings for Selected by Mike. Edit them in admin
 * (POST /admin/v1/brand-configs/:id) after setup. Support contacts and the
 * grievance officer are PLACEHOLDERS (example.com, 00000): replace them
 * before launch (board: "Pre-launch: replace placeholder contacts").
 */
export const SBM_BRAND_CONFIG = {
  handle: "selected-by-mike",
  name: "Selected by Mike",
  domain: "selectedbymike.in",
  theme_key: "sbm",
  // Default return window (decided 11 Dec 2026); editable per brand in admin,
  // and a product can be stricter or not returnable.
  return_window_days: 3,
  return_rules: {
    // PRD §5 Returns: tag code on fabrics and bags, batch match on beauty
    tag_code_required_categories: ["fabrics", "bags"],
    batch_match_required_categories: ["skin-care", "hair-care"],
  },
  shipping_rules: null,
  cod_enabled: false,
  support_email: "support@example.com",
  support_phone: "+91 00000 00000",
  grievance_officer: {
    name: "Grievance Officer (placeholder)",
    email: "grievance@example.com",
    address: "Placeholder address, Kerala, India",
  },
  notification_templates: null,
}
