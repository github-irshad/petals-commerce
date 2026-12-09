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
