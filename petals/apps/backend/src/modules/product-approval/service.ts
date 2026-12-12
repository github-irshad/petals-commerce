import { MedusaService } from "@medusajs/framework/utils"
import Listing from "./models/listing"
import ListingReview from "./models/listing-review"

class ProductApprovalModuleService extends MedusaService({ Listing, ListingReview }) {}

export default ProductApprovalModuleService
