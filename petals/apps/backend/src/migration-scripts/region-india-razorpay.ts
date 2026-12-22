import type { MedusaContainer } from "@medusajs/framework/types"
import { enableRazorpayInIndia } from "../lib/payment-providers"

/** Board #41: Razorpay in the India region when RAZORPAY_KEY_ID is set. Runs after region-india-gst. */
export default async function regionIndiaRazorpay({ container }: { container: MedusaContainer }) {
  await enableRazorpayInIndia(container)
}
