import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import crypto from "node:crypto"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { lookupHash } from "../lib/sensitive-data"

/**
 * Proves a seller user owns their sign-up email (board #201): a 6-digit code
 * by email, 10 minutes, 5 tries, one new code a minute and 5 an hour. Only
 * a keyed hash of the code is kept, and the copy in the notification record
 * is blanked once sent.
 */
export const EMAIL_CODE = { ttlMs: 10 * 60_000, resendMs: 60_000, maxPerHour: 5, maxAttempts: 5 }

const hashCode = (userId: string, code: string) => lookupHash(`seller-email-code:${userId}:${code}`)

const sendStep = createStep("send-seller-email-code", async (input: { seller_user_id: string }, { container }) => {
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const user = await sellers.retrieveSellerUser(input.seller_user_id)
  if (user.email_verified_at) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your email is already confirmed.")
  }
  const hourAgo = new Date(Date.now() - 60 * 60_000)
  const recent = await sellers.listSellerEmailCodes(
    { seller_user_id: user.id, created_at: { $gte: hourAgo } },
    { order: { created_at: "DESC" }, select: ["id", "created_at"] }
  )
  if (recent[0] && Date.now() - new Date(recent[0].created_at).getTime() < EMAIL_CODE.resendMs) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "We just sent a code. You can ask for a new one in a minute.")
  }
  if (recent.length >= EMAIL_CODE.maxPerHour) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Too many codes. Please wait an hour and try again.")
  }
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0")
  // Older codes stop working when a new one is sent.
  const open = await sellers.listSellerEmailCodes({ seller_user_id: user.id, used_at: null }, { select: ["id"] })
  if (open.length) await sellers.updateSellerEmailCodes(open.map((c) => ({ id: c.id, used_at: new Date() })))
  const row = await sellers.createSellerEmailCodes({
    seller_user_id: user.id,
    code_hash: hashCode(user.id, code),
    expires_at: new Date(Date.now() + EMAIL_CODE.ttlMs),
  })

  const notifications = container.resolve(Modules.NOTIFICATION)
  const sent = await notifications.createNotifications({
    to: user.email,
    channel: "email",
    template: "seller-email-code",
    data: { code },
    receiver_id: user.id,
    resource_id: user.id,
    resource_type: "seller_user",
    trigger_type: "seller-email-code",
    idempotency_key: `email-code:${row.id}`,
  })
  // Don't keep the code in the notification log.
  const id = (Array.isArray(sent) ? sent[0] : sent)?.id
  if (id) {
    // updateNotifications is generated on the service but not in its public type.
    const service = notifications as unknown as { updateNotifications(d: { id: string; data: object }): Promise<unknown> }
    await service.updateNotifications({ id, data: { code: "••••••" } })
  }
  return new StepResponse({ sent_to: user.email, expires_at: row.expires_at })
})

export const sendSellerEmailCodeWorkflow = createWorkflow("send-seller-email-code", (input: { seller_user_id: string }) => {
  return new WorkflowResponse(sendStep(input))
})

const verifyStep = createStep(
  "verify-seller-email-code",
  async (input: { seller_user_id: string; code: string }, { container }) => {
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    const user = await sellers.retrieveSellerUser(input.seller_user_id)
    if (user.email_verified_at) return new StepResponse({ verified: true })
    const [latest] = await sellers.listSellerEmailCodes(
      { seller_user_id: user.id, used_at: null },
      { order: { created_at: "DESC" }, take: 1 }
    )
    const wrong = "That code isn't right. Check the email and try again."
    if (!latest || new Date(latest.expires_at).getTime() < Date.now()) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This code has expired. Ask for a new one.")
    }
    if (latest.attempts >= EMAIL_CODE.maxAttempts) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Too many wrong tries. Ask for a new code.")
    }
    const given = Buffer.from(hashCode(user.id, input.code))
    const stored = Buffer.from(latest.code_hash)
    const ok = given.length === stored.length && crypto.timingSafeEqual(given, stored)
    if (!ok) {
      await sellers.updateSellerEmailCodes({ id: latest.id, attempts: latest.attempts + 1 })
      throw new MedusaError(MedusaError.Types.INVALID_DATA, wrong)
    }
    const now = new Date()
    await sellers.updateSellerEmailCodes({ id: latest.id, used_at: now })
    await sellers.updateSellerUsers({ id: user.id, email_verified_at: now })
    return new StepResponse({ verified: true })
  }
)

export const verifySellerEmailCodeWorkflow = createWorkflow(
  "verify-seller-email-code",
  (input: { seller_user_id: string; code: string }) => new WorkflowResponse(verifyStep(input))
)
