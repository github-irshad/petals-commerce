import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { SUPPORT_MODULE } from "../modules/support"
import type SupportModuleService from "../modules/support/service"
import { ORDER_GROUP_MODULE } from "../modules/order-group"
import type OrderGroupModuleService from "../modules/order-group/service"

/*
 * Bringing the seller in when the issue is with the item (#93). Our team
 * marks the ticket as needing the seller (the seller of the ticket's
 * package) and later records the seller's answer. Sellers don't see
 * tickets yet: our team contacts them for now; the Seller Centre screen
 * comes later. Only open tickets.
 */

type Row = Record<string, any>
const OPEN = ["new", "acknowledged", "waiting"]

export type AskSellerInput = { ticket_id: string; package_order_id?: string }

const markSellerAskedStep = createStep(
  "mark-seller-asked",
  async (input: AskSellerInput, { container }) => {
    const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
    const [t] = (await support.listTickets({ id: input.ticket_id }, { take: 1 })) as unknown as Row[]
    if (!t) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
    if (!OPEN.includes(t.status)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only open tickets can bring the seller in.")
    if (!t.order_id) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This ticket isn't about an order, so there is no seller to ask.")
    // Which package: the ticket's own, one the admin picks from the same order, or the only one.
    const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
    const [group] = await groups.listOrderGroups({ checkout_order_id: t.order_id }, { relations: ["allocations"], take: 1 })
    const packages = (group?.allocations ?? []).map((a) => a.order_id)
    const pkg = t.package_order_id ?? input.package_order_id ?? (packages.length === 1 ? packages[0] : null)
    if (!pkg) throw new MedusaError(MedusaError.Types.INVALID_DATA, "This order has more than one package. Choose the package the problem is with.")
    if (!packages.includes(pkg)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "That package isn't part of this ticket's order.")
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "seller.id"], filters: { id: pkg } })
    const sellerId = (data[0] as Row | undefined)?.seller?.id as string | undefined
    if (!sellerId) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No seller found for that package.")
    const before = { id: t.id, seller_id: t.seller_id ?? null, seller_asked_at: t.seller_asked_at ?? null, package_order_id: t.package_order_id ?? null }
    await support.updateTickets({ id: t.id, seller_id: sellerId, seller_asked_at: new Date(), package_order_id: pkg } as never)
    return new StepResponse({ seller_id: sellerId }, before)
  },
  async (before, { container }) => {
    if (!before) return
    await (container.resolve(SUPPORT_MODULE) as SupportModuleService).updateTickets(before as never)
  }
)

export const askSellerWorkflow = createWorkflow("ask-seller", (input: AskSellerInput) => new WorkflowResponse(markSellerAskedStep(input)))

export type SellerAnswerInput = { ticket_id: string; answer: string }

const saveSellerAnswerStep = createStep(
  "save-seller-answer",
  async (input: SellerAnswerInput, { container }) => {
    const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
    const [t] = (await support.listTickets({ id: input.ticket_id }, { take: 1 })) as unknown as Row[]
    if (!t) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
    if (!t.seller_id) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Bring the seller in first.")
    if (!OPEN.includes(t.status)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This ticket is closed.")
    const before = { id: t.id, seller_answer: t.seller_answer ?? null, seller_answered_at: t.seller_answered_at ?? null }
    await support.updateTickets({ id: t.id, seller_answer: input.answer, seller_answered_at: new Date() } as never)
    return new StepResponse({ seller_id: t.seller_id as string }, before)
  },
  async (before, { container }) => {
    if (!before) return
    await (container.resolve(SUPPORT_MODULE) as SupportModuleService).updateTickets(before as never)
  }
)

export const recordSellerAnswerWorkflow = createWorkflow("record-seller-answer", (input: SellerAnswerInput) => new WorkflowResponse(saveSellerAnswerStep(input)))
