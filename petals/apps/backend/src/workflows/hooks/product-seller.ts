import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../../modules/seller"
import type SellerModuleService from "../../modules/seller/service"
import { PRODUCT_APPROVAL_MODULE } from "../../modules/product-approval"
import type ProductApprovalModuleService from "../../modules/product-approval/service"
import { linkDefaultShippingProfile } from "../../lib/shipping-profile"

/**
 * Every product belongs to a seller (board #96). Product creation must pass
 * `additional_data.seller_id`; without it, or with a suspended seller, the
 * hook throws and Medusa rolls the new products back.
 *
 * This applies to every way products are created: the admin API, imports,
 * scripts and (Seller S2) Seller Centre.
 *
 * SECURITY: `seller_id` is trusted here because only admins and trusted
 * scripts can call product creation today. Seller Centre routes (Seller S2)
 * must take the seller from getSellerContext(), never from the request body,
 * or a seller could create products under another seller.
 */
createProductsWorkflow.hooks.productsCreated(
  async ({ products, additional_data }, { container }) => {
    const sellerId = additional_data?.seller_id
    if (typeof sellerId !== "string" || !sellerId) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Pick a seller: every product must belong to a seller (additional_data.seller_id)."
      )
    }

    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    const [seller] = await sellers.listSellers({ id: sellerId }, { select: ["id", "status"] })
    if (!seller) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "That seller doesn't exist.")
    }
    if (["suspended", "closed"].includes(seller.status)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A suspended or closed seller can't add products.")
    }

    const link = container.resolve(ContainerRegistrationKeys.LINK)
    const links = products.map((product) => ({
      [SELLER_MODULE]: { seller_id: seller.id },
      [Modules.PRODUCT]: { product_id: product.id },
    }))
    await link.create(links)

    // Every product also gets a listing (board #104). A product created
    // already published (by an admin, who is the reviewer) starts live;
    // everything else starts as a draft that must go through review.
    const approval: ProductApprovalModuleService = container.resolve(PRODUCT_APPROVAL_MODULE)
    const listings = await approval.createListings(
      products.map((p) => ({ status: p.status === "published" ? ("live" as const) : ("draft" as const) }))
    )
    const listingLinks = products.map((p, i) => ({
      [Modules.PRODUCT]: { product_id: p.id },
      [PRODUCT_APPROVAL_MODULE]: { listing_id: listings[i].id },
    }))
    await link.create(listingLinks)

    // Products need a shipping profile to be offered delivery (#40).
    const profileLinks = await linkDefaultShippingProfile(container, products.map((p) => p.id))
    return new StepResponse(links, { links: [...links, ...listingLinks, ...profileLinks], listingIds: listings.map((l) => l.id) })
  },
  async (undo, { container }) => {
    if (!undo?.links?.length) {
      return
    }
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    await link.dismiss(undo.links)
    if (undo.listingIds.length) {
      const approval: ProductApprovalModuleService = container.resolve(PRODUCT_APPROVAL_MODULE)
      await approval.deleteListings(undo.listingIds)
    }
  }
)
