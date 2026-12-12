import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import crypto from "node:crypto"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { lookupHash } from "../lib/sensitive-data"

/**
 * Proves a seller user owns their sign-up email (board #201): a 6-digit code
 * by email, 10 minutes, 5 tries, one new code a minute and 5 an hour, and
 * 10 wrong tries a day across all codes before a day's lock. Only
 * a keyed hash of the code is kept, and the copy in the notification record
 * is blanked once sent.
 */
export const EMAIL_CODE = {
  ttlMs: 10 * 60_000,
  resendMs: 60_000,
  maxPerHour: 5,
  maxAttempts: 5,
  // Across all codes: 10 wrong tries a day, then no more codes or tries for a day.
  maxDailyFailures: 10,
}

const DAY_MS = 24 * 60 * 60_000

/** Wrong tries on all of a user's codes in the last 24 hours. */
async function dailyFailures(sellers: SellerModuleService, userId: string) {
  const codes = await sellers.listSellerEmailCodes(
    { seller_user_id: userId, created_at: { $gte: new Date(Date.now() - DAY_MS) } },
    { select: ["attempts", "used_at"] }
  )
  // Every try counts. Once the email is confirmed no more codes or tries are
  // allowed, so the one right answer never matters.
  return codes.reduce((n, c) => n + c.attempts, 0)
}
const lockedOut = "Too many wrong codes today. Please try again tomorrow or contact seller support."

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
  if ((await dailyFailures(sellers, user.id)) >= EMAIL_CODE.maxDailyFailures) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, lockedOut)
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
    try {
      await service.updateNotifications({ id, data: { code: "••••••" } })
    } catch {
      // The email has gone out; don't fail the request over the log. The code
      // expires in 10 minutes and only works for this user.
      container.resolve(ContainerRegistrationKeys.LOGGER).warn("send-seller-email-code: could not blank the code in the notification log")
    }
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
    // Count the try before comparing. A per-user lock makes the daily cap and
    // the per-code cap one atomic check, so parallel requests can't get extra
    // tries out of either.
    const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const outcome: "ok" | "daily" | "code" = await pg.transaction(async (trx: typeof pg) => {
      await trx.raw("select pg_advisory_xact_lock(hashtext(?))", [`seller-email-code:${user.id}`])
      const day = await trx.raw(
        `select coalesce(sum(attempts), 0)::int as n from seller_email_code
         where seller_user_id = ? and deleted_at is null and created_at > now() - interval '1 day'`,
        [user.id]
      )
      if ((day.rows?.[0]?.n ?? 0) >= EMAIL_CODE.maxDailyFailures) return "daily"
      const claimed = await trx.raw(
        `update seller_email_code set attempts = attempts + 1, updated_at = now()
         where id = ? and used_at is null and deleted_at is null and attempts < ? and expires_at > now()
         returning id`,
        [latest.id, EMAIL_CODE.maxAttempts]
      )
      return claimed.rows?.length ? "ok" : "code"
    })
    if (outcome === "daily") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, lockedOut)
    if (outcome === "code") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Too many wrong tries. Ask for a new code.")
    const given = Buffer.from(hashCode(user.id, input.code))
    const stored = Buffer.from(latest.code_hash)
    const ok = given.length === stored.length && crypto.timingSafeEqual(given, stored)
    if (!ok) throw new MedusaError(MedusaError.Types.INVALID_DATA, wrong)
    // Use the code once, even if two right answers arrive together.
    const used = await pg.raw(
      `update seller_email_code set used_at = now(), updated_at = now() where id = ? and used_at is null returning id`,
      [latest.id]
    )
    if (!used.rows?.length) return new StepResponse({ verified: true })
    await sellers.updateSellerUsers({ id: user.id, email_verified_at: new Date() })
    return new StepResponse({ verified: true })
  }
)

export const verifySellerEmailCodeWorkflow = createWorkflow(
  "verify-seller-email-code",
  (input: { seller_user_id: string; code: string }) => new WorkflowResponse(verifyStep(input))
)
