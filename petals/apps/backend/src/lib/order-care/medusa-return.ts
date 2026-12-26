import type { MedusaContainer } from "@medusajs/framework/types"
import { beginReturnOrderWorkflow, cancelReturnRequestWorkflow, confirmReturnRequestWorkflow, requestItemReturnWorkflow } from "@medusajs/medusa/core-flows"

/** Medusa's own return for the seller order (begin, items, confirm), so its return status, stock and events work. Returns its id. */
export async function createMedusaReturn(
  container: MedusaContainer,
  input: { order_id: string; location_id: string | null; by: string; items: { line_item_id: string; quantity: number; reason: string }[] }
): Promise<string> {
  const { result: change } = await beginReturnOrderWorkflow(container).run({ input: { order_id: input.order_id, ...(input.location_id ? { location_id: input.location_id } : {}), created_by: input.by } })
  const returnId = (change as { return_id?: string }).return_id as string
  try {
    await requestItemReturnWorkflow(container).run({ input: { return_id: returnId, items: input.items.map((l) => ({ id: l.line_item_id, quantity: l.quantity, description: l.reason })) } })
    await confirmReturnRequestWorkflow(container).run({ input: { return_id: returnId, confirmed_by: input.by } })
  } catch (e) {
    await cancelReturnRequestWorkflow(container).run({ input: { return_id: returnId } }).catch(() => undefined)
    throw e
  }
  return returnId
}
