import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HELP_MODULE } from "../modules/help"
import type HelpModuleService from "../modules/help/service"
import { SELLER_HELP } from "../lib/seller-help-content"

// The starter texts (#112) said the ₹20 is charged per item; it is per order (PRD §5 Seller fees).
const OLD = {
  tip: "For each sale we keep a 12% commission plus ₹20 per item, and 18% GST on those fees. 'You get' is the price minus these, before TCS and TDS.",
  faq: "12% commission plus ₹20 per item, with 18% GST on the fees. The product list shows 'You get' for each product.",
}

/** Board #120: corrects the two fee texts, only where the admin hasn't edited them. */
export default async function sbmSellerHelpFees({ container }: ExecArgs) {
  const help: HelpModuleService = container.resolve(HELP_MODULE)
  const rows = await help.listHelpEntries({ audience: "seller", locale: "en", body: Object.values(OLD) }, { select: ["id", "kind", "key", "title"], take: 10 })
  const updates = rows.flatMap((r) => {
    const now = SELLER_HELP.find((h) => h.kind === r.kind && (h.kind === "tip" ? h.key === r.key : h.title === r.title))
    return now ? [{ id: r.id, body: now.body }] : []
  })
  if (updates.length) await help.updateHelpEntries(updates)
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`Seller help: corrected ${updates.length} fee texts.`)
}
