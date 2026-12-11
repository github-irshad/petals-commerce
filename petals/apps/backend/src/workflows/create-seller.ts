import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"

export type CreateSellerInput = {
  handle: string
  display_name: string
  legal_name?: string | null
  city?: string | null
  state?: string | null
}

const createSellerStep = createStep(
  "create-seller",
  async (input: CreateSellerInput, { container }) => {
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    const seller = await sellers.createSellers(input)
    return new StepResponse(seller, seller.id)
  },
  async (id, { container }) => {
    if (!id) {
      return
    }
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    await sellers.deleteSellers(id)
  }
)

export const createSellerWorkflow = createWorkflow("create-seller", (input: CreateSellerInput) => {
  return new WorkflowResponse(createSellerStep(input))
})

export type CreateSellerUserInput = {
  seller_id: string
  email: string
  name?: string | null
  role?: "owner" | "staff"
}

const createSellerUserStep = createStep(
  "create-seller-user",
  async ({ seller_id, ...data }: CreateSellerUserInput, { container }) => {
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    await sellers.retrieveSeller(seller_id) // 404 if the seller does not exist
    const user = await sellers.createSellerUsers({ ...data, seller_id, status: "invited" })
    return new StepResponse(user, user.id)
  },
  async (id, { container }) => {
    if (!id) {
      return
    }
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    await sellers.deleteSellerUsers(id)
  }
)

/**
 * Adds an invited seller user. Signing in (linking an auth identity) comes
 * with seller onboarding and two-step login in Seller S1.
 */
export const createSellerUserWorkflow = createWorkflow(
  "create-seller-user",
  (input: CreateSellerUserInput) => new WorkflowResponse(createSellerUserStep(input))
)
