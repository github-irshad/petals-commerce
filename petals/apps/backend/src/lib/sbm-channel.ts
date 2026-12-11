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
  // Placeholder until per-seller delivery charges (board #88); editable in admin.
  standardShipping: { name: "Standard delivery", amount: 99, code: "standard" },
} as const

/**
 * Starting brand settings for Selected by Mike. Edit them in admin
 * (POST /admin/v1/brand-configs/:id) after setup; support contacts and the
 * grievance officer are left empty until they are decided.
 */
export const SBM_BRAND_CONFIG = {
  handle: "selected-by-mike",
  name: "Selected by Mike",
  domain: "selectedbymike.in",
  theme_key: "sbm",
  // Placeholder default; each product page shows its own return window.
  return_window_days: 7,
  return_rules: {
    // PRD §5 Returns: tag code on fabrics and bags, batch match on beauty
    tag_code_required_categories: ["fabrics", "bags"],
    batch_match_required_categories: ["skin-care", "hair-care"],
  },
  shipping_rules: null,
  cod_enabled: false,
  support_email: null,
  support_phone: null,
  grievance_officer: null,
  notification_templates: null,
}
