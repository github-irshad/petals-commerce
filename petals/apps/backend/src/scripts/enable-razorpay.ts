import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { enableRazorpayInIndia } from "../lib/payment-providers"

/** `npx medusa exec ./src/scripts/enable-razorpay.ts`: offer Razorpay in India after adding its keys (#41). */
export default async function enableRazorpay({ container }: ExecArgs) {
  const ok = await enableRazorpayInIndia(container)
  if (!ok) container.resolve(ContainerRegistrationKeys.LOGGER).warn("Razorpay isn't configured (RAZORPAY_KEY_ID) or the India region is missing.")
}
