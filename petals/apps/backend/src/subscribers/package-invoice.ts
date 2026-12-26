import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { PACKAGE_SHIPMENT_EVENT } from "../workflows/record-shipment-event"
import { issuePackageInvoiceWorkflow } from "../workflows/issue-package-invoice"

/**
 * The GST invoice is issued when a package ships (#90, #91), on the worker,
 * unless the seller already printed it for the box (#115).
 * A failure is logged; the issue-missing-invoices job tries again.
 */
type Data = { order_id?: string; status?: string; moved?: boolean }

export default async function packageInvoice({ event, container }: SubscriberArgs<Data>) {
  const d = event.data ?? {}
  if (!d.order_id || d.status !== "shipped" || !d.moved) return
  try {
    await issuePackageInvoiceWorkflow(container).run({ input: { order_id: d.order_id } })
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`package-invoice ${d.order_id}: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: PACKAGE_SHIPMENT_EVENT }
