import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import crypto from "node:crypto"
import { SHOPPER_AUTH_MODULE } from "../modules/shopper-auth"
import type ShopperAuthModuleService from "../modules/shopper-auth/service"
import { lookupHash } from "../lib/sensitive-data"

/**
 * Shopper email verification (board #34): a 6-digit code to the email the
 * shopper added, bound to that exact address. 10 minutes, 5 tries, one new
 * code a minute and 5 an hour, 10 wrong tries a day across all codes. Only a
 * keyed hash of the code is kept and the copy in the notification log is
 * blanked. Once confirmed, the email becomes the account's email (receipts,
 * invoices); whether another account already uses it is only checked then,
 * so this can't be used to look up who has an account.
 */
export const SHOPPER_EMAIL_CODE = { ttlMs: 10 * 60_000, resendMs: 60_000, maxPerHour: 5, maxAttempts: 5, maxDailyFailures: 10 }
const DAY_MS = 24 * 60 * 60_000
const lockedOut = "Too many wrong codes today. Please try again tomorrow."
const hashCode = (customerId: string, email: string, code: string) => lookupHash(`shopper-email-code:${customerId}:${email}:${code}`)
const svc = (c: { resolve: (k: string) => unknown }) => c.resolve(SHOPPER_AUTH_MODULE) as ShopperAuthModuleService

async function dailyFailures(s: ShopperAuthModuleService, customerId: string) {
  const codes = await s.listShopperEmailCodes({ customer_id: customerId, created_at: { $gte: new Date(Date.now() - DAY_MS) } }, { select: ["attempts"] })
  return codes.reduce((n, c) => n + c.attempts, 0)
}

const sendShopperEmailCodeStep = createStep("send-shopper-email-code", async (input: { customer_id: string; email: string }, { container }) => {
  const s = svc(container)
  const customers = container.resolve(Modules.CUSTOMER)
  const customer = (await customers.retrieveCustomer(input.customer_id, { select: ["id", "email", "metadata"] })) as { id: string; email: string | null; metadata: Record<string, unknown> | null }
  const email = input.email.trim().toLowerCase()
  if (customer.email === email) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This email is already confirmed.")

  const recent = await s.listShopperEmailCodes(
    { customer_id: customer.id, created_at: { $gte: new Date(Date.now() - 60 * 60_000) } },
    { order: { created_at: "DESC" }, select: ["id", "created_at"] }
  )
  if (recent[0] && Date.now() - new Date(recent[0].created_at).getTime() < SHOPPER_EMAIL_CODE.resendMs) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "We just sent a code. You can ask for a new one in a minute.")
  }
  if ((await dailyFailures(s, customer.id)) >= SHOPPER_EMAIL_CODE.maxDailyFailures) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, lockedOut)
  if (recent.length >= SHOPPER_EMAIL_CODE.maxPerHour) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Too many codes. Please wait an hour and try again.")

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0")
  // Older codes stop working when a new one is sent.
  const open = await s.listShopperEmailCodes({ customer_id: customer.id, used_at: null }, { select: ["id"] })
  if (open.length) await s.updateShopperEmailCodes(open.map((c) => ({ id: c.id, used_at: new Date() })))
  const row = await s.createShopperEmailCodes({ customer_id: customer.id, email, code_hash: hashCode(customer.id, email, code), expires_at: new Date(Date.now() + SHOPPER_EMAIL_CODE.ttlMs) })
  // The profile shows the address as "not confirmed" until the code is entered.
  await customers.updateCustomers(customer.id, { metadata: { ...(customer.metadata ?? {}), email_unconfirmed: email } })

  const notifications = container.resolve(Modules.NOTIFICATION)
  const sent = await notifications.createNotifications({
    to: email,
    channel: "email",
    template: "shopper-email-code",
    data: { code },
    receiver_id: customer.id,
    trigger_type: "shopper-email-code",
    idempotency_key: `shopper-email-code:${row.id}`,
  })
  const id = (Array.isArray(sent) ? sent[0] : sent)?.id
  if (id) {
    const service = notifications as unknown as { updateNotifications(d: { id: string; data: object }): Promise<unknown> }
    try {
      await service.updateNotifications({ id, data: { code: "••••••" } })
    } catch {
      container.resolve(ContainerRegistrationKeys.LOGGER).warn("send-shopper-email-code: could not blank the code in the notification log")
    }
  }
  return new StepResponse({ sent_to: email, expires_at: row.expires_at })
})

export const sendShopperEmailCodeWorkflow = createWorkflow("send-shopper-email-code", (input: { customer_id: string; email: string }) => {
  return new WorkflowResponse(sendShopperEmailCodeStep(input))
})

const verifyShopperEmailCodeStep = createStep("verify-shopper-email-code", async (input: { customer_id: string; code: string }, { container }) => {
  const s = svc(container)
  const [latest] = await s.listShopperEmailCodes({ customer_id: input.customer_id, used_at: null }, { order: { created_at: "DESC" }, take: 1 })
  if (!latest || new Date(latest.expires_at).getTime() < Date.now()) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This code has expired. Ask for a new one.")
  }
  // Count the try before comparing, under a per-shopper lock, so parallel requests get no extra tries.
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const outcome: "ok" | "daily" | "code" = await pg.transaction(async (trx: typeof pg) => {
    await trx.raw("select pg_advisory_xact_lock(hashtext(?))", [`shopper-email-code:${input.customer_id}`])
    const day = await trx.raw(
      `select coalesce(sum(attempts), 0)::int as n from shopper_email_code
       where customer_id = ? and deleted_at is null and created_at > now() - interval '1 day'`,
      [input.customer_id]
    )
    if ((day.rows?.[0]?.n ?? 0) >= SHOPPER_EMAIL_CODE.maxDailyFailures) return "daily"
    const claimed = await trx.raw(
      `update shopper_email_code set attempts = attempts + 1, updated_at = now()
       where id = ? and used_at is null and deleted_at is null and attempts < ? and expires_at > now() returning id`,
      [latest.id, SHOPPER_EMAIL_CODE.maxAttempts]
    )
    return claimed.rows?.length ? "ok" : "code"
  })
  if (outcome === "daily") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, lockedOut)
  if (outcome === "code") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Too many wrong tries. Ask for a new code.")
  const given = Buffer.from(hashCode(input.customer_id, latest.email, input.code))
  const stored = Buffer.from(latest.code_hash)
  if (!(given.length === stored.length && crypto.timingSafeEqual(given, stored))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "That code isn't right. Check the email and try again.")
  }
  const used = await pg.raw(`update shopper_email_code set used_at = now(), updated_at = now() where id = ? and used_at is null returning id`, [latest.id])
  if (!used.rows?.length) return new StepResponse({ email: latest.email })

  // Only now, with the address proven, check whether another account uses it.
  const customers = container.resolve(Modules.CUSTOMER)
  const taken = (await customers.listCustomers({ email: latest.email, has_account: true }, { select: ["id"] })).filter((c) => c.id !== input.customer_id)
  if (taken.length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This email is already used by another account.")
  const me = (await customers.retrieveCustomer(input.customer_id, { select: ["id", "metadata"] })) as { metadata: Record<string, unknown> | null }
  // Medusa merges metadata; an empty string removes the key.
  await customers.updateCustomers(input.customer_id, { email: latest.email, metadata: { ...(me.metadata ?? {}), email_unconfirmed: "" } } as never)
  return new StepResponse({ email: latest.email })
})

export const verifyShopperEmailCodeWorkflow = createWorkflow("verify-shopper-email-code", (input: { customer_id: string; code: string }) => {
  return new WorkflowResponse(verifyShopperEmailCodeStep(input))
})
