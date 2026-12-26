import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import type { Level, Metric } from "../lib/seller-health/rules"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { SELLER_HEALTH_MODULE } from "../modules/seller-health"
import type SellerHealthModuleService from "../modules/seller-health/service"

/*
 * Steps on a seller's account (board #129, lifecycles §14): start, end and
 * appeal. The action row is the log; the seller's status follows it.
 */

/** The seller status that goes with each level. */
const STATUS = { warning: "approved", restricted: "restricted", paused: "paused", suspended: "suspended" } as const satisfies Record<Level, string>
const CAN_ACT = ["approved", "restricted", "paused", "suspended"]

type Container = { resolve: (k: string) => any }
const healthOf = (c: Container) => c.resolve(SELLER_HEALTH_MODULE) as SellerHealthModuleService
const sellersOf = (c: Container) => c.resolve(SELLER_MODULE) as SellerModuleService
// The same lock as settings changes: closing and suspending can't cross.
const locked = <T>(c: Container, sellerId: string, work: () => Promise<T>): Promise<T> => c.resolve(Modules.LOCKING).execute(`seller-change:${sellerId}`, work, { timeout: 15 })

type ActionRow = Awaited<ReturnType<SellerHealthModuleService["retrieveSellerAction"]>>
type Undo = { created?: string; before?: Partial<ActionRow> & { id: string }; seller?: { id: string; status: string } }

const keep = (a: ActionRow) => ({
  id: a.id,
  ended_at: a.ended_at,
  ended_by: a.ended_by,
  ended_reason: a.ended_reason,
  appeal_status: a.appeal_status,
  appeal_text: a.appeal_text,
  appealed_at: a.appealed_at,
  appeal_note: a.appeal_note,
  appeal_decided_by: a.appeal_decided_by,
  appeal_decided_at: a.appeal_decided_at,
})

async function undoStep(container: Container, undo: Undo) {
  if (undo.created) await healthOf(container).deleteSellerActions(undo.created)
  if (undo.before) await healthOf(container).updateSellerActions(undo.before as never)
  if (undo.seller) await sellersOf(container).updateSellers(undo.seller as never)
}

export type SetSellerLevelInput = {
  seller_id: string
  level: Level | "lifted"
  reason: string
  slipped?: Partial<Record<Metric, number>> | null
  /** "system" for the daily check, else the admin user. */
  by: string
  /** The daily check decided from this row (null: none); if it is no longer the active one, nothing is done. */
  expected?: string | null
}
type Outcome = { action_id: string; seller_id: string; level: Level | "lifted"; reason: string } | null

const setLevelStep = createStep(
  "set-seller-level",
  async (input: SetSellerLevelInput, { container }) => {
    const done = await locked(container, input.seller_id, async (): Promise<{ outcome: Outcome; undo: Undo }> => {
      const health = healthOf(container)
      const sellers = sellersOf(container)
      const seller = await sellers.retrieveSeller(input.seller_id, { select: ["id", "status"] })
      const [active] = await health.listSellerActions({ seller_id: seller.id, ended_at: null }, { take: 1 })
      if (input.expected !== undefined && (input.expected !== (active?.id ?? null) || !CAN_ACT.includes(seller.status))) return { outcome: null, undo: {} }
      if (!CAN_ACT.includes(seller.status)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This seller is ${seller.status.replace("_", " ")}, so this can't be done.`)
      if (input.level === "lifted" && !active && seller.status === "approved") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "There is nothing to lift.")
      if (active?.level === input.level) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This seller is already at this step.")

      const undo: Undo = {}
      const now = new Date()
      try {
        if (active) {
          undo.before = keep(active)
          await health.updateSellerActions({
            id: active.id,
            ended_at: now,
            ended_by: input.by,
            ended_reason: input.level === "lifted" ? input.reason : "Moved to the next step.",
            // An appeal still waiting is answered by what happened.
            ...(active.appeal_status === "open" ? { appeal_status: input.level === "lifted" ? ("accepted" as const) : ("rejected" as const), appeal_note: input.reason, appeal_decided_by: input.by, appeal_decided_at: now } : {}),
          })
        }
        let actionId = active?.id ?? ""
        if (input.level !== "lifted") {
          const created = await health.createSellerActions({ seller_id: seller.id, level: input.level, reason: input.reason, slipped: (input.slipped ?? null) as never, started_by: input.by, starts_at: now })
          undo.created = created.id
          actionId = created.id
        }
        const status = input.level === "lifted" ? "approved" : STATUS[input.level]
        if (status !== seller.status) {
          undo.seller = { id: seller.id, status: seller.status }
          await sellers.updateSellers({ id: seller.id, status })
        }
        return { outcome: { action_id: actionId || seller.id, seller_id: seller.id, level: input.level, reason: input.reason }, undo }
      } catch (e) {
        await undoStep(container, undo)
        throw e
      }
    })
    return new StepResponse(done.outcome, done.undo)
  },
  async (undo: Undo | undefined, { container }) => {
    if (undo) await undoStep(container, undo)
  }
)

/** Event data; with no outcome there is no seller and the subscriber does nothing. */
const told = (o: Outcome, kind: string) => ({ eventName: "seller.health_action", data: { seller_id: o?.seller_id ?? null, action_id: o?.action_id ?? null, kind, reason: o?.reason ?? null } })

export const setSellerLevelWorkflow = createWorkflow("set-seller-level", (input: SetSellerLevelInput) => {
  const outcome = setLevelStep(input)
  emitEventStep(transform({ input, outcome }, ({ input, outcome }) => told(outcome, input.level)))
  return new WorkflowResponse(outcome)
})

// ---------------------------------------------------------------------------
// Appeals
// ---------------------------------------------------------------------------

const appealStep = createStep(
  "appeal-seller-action",
  async (input: { seller_id: string; action_id: string; text: string }, { container }) => {
    const before = await locked(container, input.seller_id, async () => {
      const health = healthOf(container)
      const [action] = await health.listSellerActions({ id: input.action_id, seller_id: input.seller_id }, { take: 1 })
      if (!action) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found.")
      if (action.ended_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This step has already ended.")
      if (action.appeal_status) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You've already appealed this step.")
      await health.updateSellerActions({ id: action.id, appeal_status: "open", appeal_text: input.text, appealed_at: new Date() })
      return keep(action)
    })
    return new StepResponse({ id: input.action_id }, { before } as Undo)
  },
  async (undo: Undo | undefined, { container }) => {
    if (undo) await undoStep(container, undo)
  }
)
export const appealSellerActionWorkflow = createWorkflow("appeal-seller-action", (input: { seller_id: string; action_id: string; text: string }) => new WorkflowResponse(appealStep(input)))

const rejectAppealStep = createStep(
  "reject-seller-appeal",
  async (input: { action_id: string; note: string; by: string }, { container }) => {
    const health = healthOf(container)
    const [found] = await health.listSellerActions({ id: input.action_id }, { take: 1, select: ["id", "seller_id"] })
    if (!found) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Appeal not found.")
    const before = await locked(container, found.seller_id, async () => {
      const action = await health.retrieveSellerAction(found.id)
      if (action.appeal_status !== "open") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This appeal isn't waiting for an answer.")
      await health.updateSellerActions({ id: action.id, appeal_status: "rejected", appeal_note: input.note, appeal_decided_by: input.by, appeal_decided_at: new Date() })
      return keep(action)
    })
    return new StepResponse({ action_id: found.id, seller_id: found.seller_id, level: "warning" as const, reason: input.note } as NonNullable<Outcome>, { before } as Undo)
  },
  async (undo: Undo | undefined, { container }) => {
    if (undo) await undoStep(container, undo)
  }
)
export const rejectSellerAppealWorkflow = createWorkflow("reject-seller-appeal", (input: { action_id: string; note: string; by: string }) => {
  const outcome = rejectAppealStep(input)
  emitEventStep(transform(outcome, (o) => told(o, "appeal_rejected")))
  return new WorkflowResponse(outcome)
})
