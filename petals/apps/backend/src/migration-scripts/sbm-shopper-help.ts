import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HELP_MODULE } from "../modules/help"
import type HelpModuleService from "../modules/help/service"
import { SHOPPER_HELP } from "../lib/shopper-help-content"

/**
 * Board #184: starter questions for the shop's help centre, in English.
 * Adds only questions that aren't there yet (by question, deleted ones
 * included), so the admin's edits and deletions are never undone.
 */
export default async function sbmShopperHelp({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const help: HelpModuleService = container.resolve(HELP_MODULE)
  const existing = await help.listHelpEntries({ audience: "shopper", locale: "en", kind: "faq" }, { select: ["title"], take: 1000, withDeleted: true })
  const have = new Set(existing.map((e) => e.title))
  const add = SHOPPER_HELP.map((h, i) => ({ ...h, rank: i * 10 })).filter((h) => !have.has(h.title))
  if (add.length) {
    await help.createHelpEntries(
      add.map((h) => ({ kind: "faq" as const, audience: "shopper" as const, locale: "en", key: null, pages: h.pages, title: h.title, body: h.body, rank: h.rank })) as never
    )
  }
  logger.info(`Shopper help: added ${add.length} questions.`)
}
