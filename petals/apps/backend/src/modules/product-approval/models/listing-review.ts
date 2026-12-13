import { model } from "@medusajs/framework/utils"
import Listing from "./listing"

/** Append-only history of every move of a listing: who, what, why, when. */
const ListingReview = model
  .define("listing_review", {
    id: model.id({ prefix: "lrev" }).primaryKey(),
    // submitted, approved, sent_back, deactivated, price_change
    decision: model.enum(["submitted", "approved", "sent_back", "deactivated", "price_change", "edited"]),
    reason: model.text().nullable(),
    // Admin user id, seller user id, or "system"
    actor: model.text(),
    actor_type: model.enum(["admin", "seller", "system"]),
    at: model.dateTime(),
    listing: model.belongsTo(() => Listing, { mappedBy: "reviews" }),
  })
  .indexes([{ on: ["listing_id", "at"] }])

export default ListingReview
