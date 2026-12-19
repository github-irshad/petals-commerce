# ADR-006: Delivery zones from PIN codes, priced on the server

- **Status:** Accepted
- **Date:** 2026-12-19
- **Board task:** #87 (pincode check), #40 (cart shipping), #88 (per-seller packages)

## Context

PRD §5 Delivery (board #195) charges each seller's package a flat amount by zone and weight slab: local, regional, national, special areas. No courier is signed up yet, so nothing can tell us a PIN code's district, state or serviceability. We still need a delivery check on the product page, arrival dates and a delivery charge in the bag. Owner decision (19 Dec 2026): use our own table now; couriers plug in later. Vendors must stay swappable (ADR-003).

## Options

1. **India Post PIN directory** (about 19,000 rows) as a table: exact district and state per PIN. A large dataset to import and keep current; still says nothing about courier serviceability.
2. **Read the zone from the PIN codes themselves:** the first 3 digits are the sorting district (about the city), the first 2 the postal circle (about the state), and special areas have known prefixes. No data to maintain; admin blocks PIN codes or prefixes we can't serve. Boundaries are approximate (a few towns near a state border count as the neighbouring circle).
3. **Wait for a courier API.** Blocks the bag and checkout.

## Decision

Option 2, behind a `DeliveryProvider` interface (`src/lib/delivery/`) whose `manual` provider reads the brand's `shipping_rules` (rates, transit days, blocked PIN codes). Courier providers implement the same interface later and can replace or sit beside it per brand.

In the cart (#40), the delivery charge is a **calculated** Medusa shipping option. Medusa calls our fulfillment provider with the cart; the per-seller packages, weights and pickup PIN codes are worked out on the server in the `setCalculatedShippingPricingContext` hook from the cart's own line items, never from anything the shopper sends.

## Consequences

- Delivery works with no vendor and no dataset; rates are admin-editable (Settings → Brands → Delivery charges). The seeded rates are placeholders until set against courier costs.
- Zones near circle borders can be one band off; admin can block problem PIN codes. Revisit when a courier's serviceability API is connected (board #117).
- Sellers don't enter package weight yet: items without a weight use `default_item_weight_g`. Follow-up: weight and size on the seller's product form.
- Platform holidays aren't in arrival dates yet (Seller S3 shipping rules screen).
