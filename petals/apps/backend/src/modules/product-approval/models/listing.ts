import { model } from "@medusajs/framework/utils"
import ListingReview from "./listing-review"

/**
 * A product's place in the approval flow (board #104, backend-schema §4.1,
 * lifecycles §10). The listing status is the source of truth; the Medusa
 * product status follows it, so the Store API (published only) shows live
 * products only:
 *
 *   draft → draft · pending → proposed · live → published ·
 *   sent_back → rejected · inactive → draft
 */
const Listing = model
  .define("listing", {
    id: model.id({ prefix: "lst" }).primaryKey(),
    status: model.enum(["draft", "pending", "live", "sent_back", "inactive"]).default("draft"),
    submitted_at: model.dateTime().nullable(),
    reviewed_at: model.dateTime().nullable(),
    reviewed_by: model.text().nullable(),
    // Shown to the seller
    sent_back_reason: model.text().nullable(),
    // { [variant_id]: { [currency_code]: amount } } at approval
    approved_price_snapshot: model.json().nullable(),
    reviews: model.hasMany(() => ListingReview, { mappedBy: "listing" }),
  })
  .indexes([{ on: ["status"] }])

export default Listing
