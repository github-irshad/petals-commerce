import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { SUPPORT_MODULE } from "../modules/support"
import type SupportModuleService from "../modules/support/service"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { adminTicketView } from "./support"

/** Display names of the sellers brought in on these tickets (#93), in one query. */
export async function sellerNames(container: MedusaContainer, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))]
  if (!unique.length) return new Map<string, string>()
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const rows = await sellers.listSellers({ id: unique }, { select: ["id", "display_name"] })
  return new Map(rows.map((s) => [s.id, s.display_name as string]))
}

/** One ticket as admin sees it, with its thread, photos and seller. */
export async function adminTicket(container: MedusaContainer, id: string) {
  const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
  const [row] = /^tkt_[A-Za-z0-9]{1,60}$/.test(id) ? await support.listTickets({ id }, { relations: ["attachments", "messages"], take: 1 }) : []
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
  const names = await sellerNames(container, [row.seller_id])
  return adminTicketView(row as never, new Date(), names)
}
