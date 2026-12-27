import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HELP_MODULE } from "../modules/help"
import type HelpModuleService from "../modules/help/service"
import { SELLER_HELP } from "../lib/seller-help-content"

// The starter texts named the rates (12% and ₹20), which go out of date when the admin changes the fees.
const OLD = {
  tip: "For each sale we keep a commission on the item price and one fixed fee per order, plus 18% GST on those fees. At launch that is 12% and ₹20. 'You get' is the price minus these for one item sold on its own, before TCS and TDS.",
  faq: "A commission on each item and one fixed fee per order (12% and ₹20 at launch), with 18% GST on the fees. The product list shows 'You get' for each product, and each order shows every fee. If you ship an order yourself, you also keep the delivery charge the shopper paid.",
}

/** Takes the fee rates out of the two fee texts, only where the admin hasn't edited them. */
export default async function sbmSellerHelpFeeRates({ container }: ExecArgs) {
  const help: HelpModuleService = container.resolve(HELP_MODULE)
  const rows = await help.listHelpEntries({ audience: "seller", locale: "en", body: Object.values(OLD) }, { select: ["id", "kind", "key", "title"], take: 10 })
  const updates = rows.flatMap((r) => {
    const now = SELLER_HELP.find((h) => h.kind === r.kind && (h.kind === "tip" ? h.key === r.key : h.title === r.title))
    return now ? [{ id: r.id, body: now.body }] : []
  })
  if (updates.length) await help.updateHelpEntries(updates)
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`Seller help: took the rates out of ${updates.length} fee texts.`)
}
