import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SHOPPER_HELP } from "../lib/shopper-help-content"
import { HELP_MODULE } from "../modules/help"
import type HelpModuleService from "../modules/help/service"
import sbmShopperHelp from "./sbm-shopper-help"

// The starter answers (#184) from before shoppers could return, cancel and get refunds themselves.
const OLD = [
  "Each product page says whether it can be returned and for how long: \"Returnable within N days of delivery\" or \"Not returnable\". Your order page shows the last day for each item. To return something, report a problem about that order and choose \"Return or refund\"; we'll arrange it with the seller.",
  "Online payments are refunded to the card, UPI or account you paid with. For cash on delivery orders we ask for your UPI ID or bank account. How long it takes to show depends on your bank or payment app.",
  "Every product is hand-picked by Mike and sold by a verified seller. Each package on your order page shows which seller it's from.",
]

/** Board #62: adds the new questions and rewrites the outdated answers, only where the admin hasn't edited them. */
export default async function sbmShopperHelpFaqs(args: ExecArgs) {
  const { container } = args
  await sbmShopperHelp(args)
  const help: HelpModuleService = container.resolve(HELP_MODULE)
  const rows = await help.listHelpEntries({ audience: "shopper", locale: "en", kind: "faq", body: OLD }, { select: ["id", "title"], take: 50 })
  const updates = rows.flatMap((r) => {
    const now = SHOPPER_HELP.find((h) => h.title === r.title)
    return now ? [{ id: r.id, body: now.body }] : []
  })
  if (updates.length) await help.updateHelpEntries(updates)
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`Shopper help: rewrote ${updates.length} answers.`)
}
