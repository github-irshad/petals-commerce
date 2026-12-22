import type { MedusaContainer } from "@medusajs/framework/types"
import { enableCodInIndia } from "../lib/payment-providers"

/** Board #89: cash on delivery in the India region. Runs after region-india-gst. Whether a bag may use it is decided per order (src/lib/cod.ts). */
export default async function regionIndiaCod({ container }: { container: MedusaContainer }) {
  await enableCodInIndia(container)
}
