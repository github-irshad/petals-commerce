import { createStep, createWorkflow, StepResponse, transform, when, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { assertSellerOwnsProduct } from "./seller-product"
import { setProductAttributesWorkflow } from "./set-product-attributes"
import { moveListingWorkflow } from "./product-listing"

/**
 * A seller sets their product's attribute values (fabric, skin type…, #109).
 * Own products only, locked while under review; a change to a live product
 * sends it back to review. Values are checked against the category's set.
 */
export type SellerAttributesInput = { seller_id: string; seller_user_id: string; product_id: string; values: Record<string, unknown> }

const checkStep = createStep("check-seller-product-attributes", async (input: SellerAttributesInput, { container }) => {
  await assertSellerOwnsProduct(container, input.seller_id, input.product_id)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "product", fields: ["listing.status"], filters: { id: input.product_id } })
  const status = (data[0] as { listing?: { status?: string } | null } | undefined)?.listing?.status
  if (status === "pending") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This product is waiting for review. Take it off review to change its details.")
  }
  return new StepResponse({ live: status === "live" })
})

export const setSellerProductAttributesWorkflow = createWorkflow("set-seller-product-attributes", (input: SellerAttributesInput) => {
  const checked = checkStep(input)
  setProductAttributesWorkflow.runAsStep({ input: transform(input, (i) => ({ product_id: i.product_id, values: i.values as never })) })
  when({ checked }, ({ checked }) => checked.live).then(() => {
    moveListingWorkflow.runAsStep({
      input: transform(input, (i) => ({
        product_id: i.product_id,
        move: "edited" as const,
        actor: i.seller_user_id,
        actor_type: "seller" as const,
        reason: "The seller changed the product's details.",
      })),
    })
  })
  return new WorkflowResponse(transform({ checked }, ({ checked }) => ({ back_to_review: checked.live })))
})
