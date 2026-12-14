import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HELP_MODULE } from "../modules/help"
import type HelpModuleService from "../modules/help/service"
import { SELLER_HELP } from "../lib/seller-help-content"

/**
 * Board #112: starter "?" tips and FAQs for Seller Centre, in English.
 * Adds only what isn't there yet (tips by key, FAQs by question), so the
 * admin's later edits are never overwritten.
 */
export default async function sbmSellerHelp({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const help: HelpModuleService = container.resolve(HELP_MODULE)
  const existing = await help.listHelpEntries({ audience: "seller", locale: "en" }, { select: ["kind", "key", "title"], take: 1000, withDeleted: true })
  const have = new Set(existing.map((e) => (e.kind === "tip" ? `tip:${e.key}` : `faq:${e.title}`)))
  const add = SELLER_HELP.map((h, i) => ({ ...h, rank: i * 10 })).filter((h) => !have.has(h.kind === "tip" ? `tip:${h.key}` : `faq:${h.title}`))
  if (add.length) {
    await help.createHelpEntries(
      add.map((h) => ({
        kind: h.kind,
        audience: "seller" as const,
        locale: "en",
        key: h.kind === "tip" ? h.key : null,
        pages: h.kind === "faq" ? h.pages : null,
        title: h.title,
        body: h.body,
        rank: h.rank,
      })) as never
    )
  }
  logger.info(`Seller help: added ${add.length} tips and questions.`)
}
