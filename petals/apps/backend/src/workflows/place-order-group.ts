import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import type { MedusaContainer } from "@medusajs/framework/types"
import { placeOrderGroup, undoOrderGroup, type PlacedGroup } from "../lib/order-group/place"

/*
 * One order per seller, grouped under one checkout (ADR-004, ADR-007). Runs
 * after Medusa has placed the order from the bag (subscriber on order.placed,
 * and the split-unsplit-orders job as a safety net). Once per bag; a failed
 * split is undone and retried, the paid order is never refunded for it.
 */
type Input = { order_id: string; cart_id: string }

const placeOrderGroupStep = createStep(
  "place-order-group",
  async (input: Input, { container }) => {
    const placed = await placeOrderGroup(container as MedusaContainer, input.order_id, input.cart_id)
    return new StepResponse(placed, placed)
  },
  async (placed: PlacedGroup | null | undefined, { container }) => {
    await undoOrderGroup(container as MedusaContainer, placed)
  }
)

export const placeOrderGroupWorkflow = createWorkflow("place-order-group", (input: Input) => {
  acquireLockStep({ key: input.cart_id, timeout: 30, ttl: 120 })
  const placed = placeOrderGroupStep(input)
  releaseLockStep({ key: input.cart_id })
  return new WorkflowResponse(placed)
})
