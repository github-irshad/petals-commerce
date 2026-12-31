import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { announceRefund } from "../audit/context"
import { refundSources } from "../refund-sources"
import { REFUND_FAILED_AT_PROVIDER, refundKey, type ProviderRefund } from "../refund-status"
import { refundablePayment, type PackageInfo } from "./package"
// Circular with return-moves (it refunds through here); only used at call time.
import { markReturnRefunded } from "./return-moves"

/*
 * Package refunds (#44, #45; lifecycles §7). A row is written first (one per
 * cancellation or return), then the refund is asked for through Medusa's
 * payment module on the checkout order's payment with the row's key (its id,
 * refund-status.ts) as the idempotency key: a retry (the job below, or a person) never moves money
 * twice, and Medusa itself refuses more than was captured. Each package is
 * capped by its payment allocation (ADR-004) less what was already refunded
 * for it. A failed refund never undoes the cancellation or return: it is
 * marked failed, retried up to 5 times, then listed for a person.
 */

export type PackageRefundRow = {
  id: string
  order_id: string
  order_group_id: string
  kind: "cancellation" | "return" | "undelivered"
  source_id: string
  method: "original" | "upi"
  amount: number
  currency_code: string
  payment_id: string | null
  status: "pending" | "processing" | "refunded" | "failed" | "pending_payout"
  medusa_refund_id: string | null
  provider_refund_id: string | null
  rounds: number
  attempts: number
  error: string | null
  updated_at: string | Date
}

export const MAX_REFUND_ATTEMPTS = 5
/** A row left "processing" longer than this belongs to a run that died. */
const IN_FLIGHT_MS = 15 * 60_000

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * What can still be refunded for this package: its allocation less every
 * refund already recorded for it, and never more than is left on the
 * checkout payment. A refund on the payment that no package refund accounts
 * for (made another way) stops all package refunds on the order until the
 * team has checked it, so a package can never be refunded past what was paid.
 */
export async function refundableLeft(container: MedusaContainer, pkg: Pick<PackageInfo, "order_id" | "group_id" | "allocation" | "payments" | "cod">, exceptId?: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const rows = (await care.listPackageRefunds({ order_group_id: pkg.group_id }, { select: ["id", "order_id", "amount", "status", "method"] })) as unknown as { id: string; order_id: string; amount: unknown; status: string; method: string }[]
  const used = rows.filter((r) => r.order_id === pkg.order_id && r.id !== exceptId).reduce((a, r) => a + Number(r.amount), 0)
  const online = pkg.payments.filter((p) => !/cod/i.test(p.provider_id))
  const refundedAtProvider = online.reduce((a, p) => a + p.refunded, 0)
  const attributed = rows.filter((r) => r.method === "original" && (r.status === "refunded" || r.status === "processing")).reduce((a, r) => a + Number(r.amount), 0)
  if (refundedAtProvider > attributed + 0.01) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order has a refund we can't match to a package. Our team needs to check it before anything else is refunded.")
  }
  const onPayment = online.reduce((a, p) => a + Math.max(0, p.captured - p.refunded), 0)
  return Math.max(0, round2(Math.min(pkg.allocation - used, pkg.cod ? Infinity : onPayment)))
}

/** The online refund for a package, or null when nothing was paid online. Throws if the amount is over the cap. */
export function planOnlineRefund(pkg: PackageInfo, amount: number, left: number) {
  if (pkg.cod || amount <= 0) return null
  // Nothing taken online (e.g. only authorised, never captured): nothing to give back.
  if (!pkg.payments.some((p) => !/cod/i.test(p.provider_id) && p.captured > 0)) return null
  if (amount > left + 0.005) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This refund is more than what is left to refund for the package.")
  const payment = refundablePayment(pkg.payments, amount)
  return { payment_id: payment?.id ?? null, amount: round2(amount), currency_code: pkg.currency_code }
}

type IssueOptions = { now?: Date; createdBy?: string }

/** One at a time per refund: sending it, and what the provider says about it later (refund-settle.ts). */
export const lockRefund = <T>(container: MedusaContainer, refundId: string, work: () => Promise<T>) => container.resolve(Modules.LOCKING).execute(`package-refund:${refundId}`, work, { timeout: 30 })

/**
 * Sends one package refund to the payment provider (idempotent). Returns the
 * row as it ends: refunded only if the provider has already paid it, else
 * "processing" (on the way) until its message or the slow check says so
 * (EC-297). Never throws for a provider failure: the row is marked failed for
 * the retry job and the admin list.
 */
export async function issuePackageRefund(container: MedusaContainer, refundId: string, options: IssueOptions = {}): Promise<PackageRefundRow | null> {
  return lockRefund(container, refundId, () => issue(container, refundId, options))
}

async function issue(container: MedusaContainer, refundId: string, { now = new Date(), createdBy }: IssueOptions): Promise<PackageRefundRow | null> {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const [row] = (await care.listPackageRefunds({ id: refundId }, { take: 1 })) as unknown as PackageRefundRow[]
  if (!row || row.method !== "original") return row ?? null
  if (row.status === "refunded" || row.status === "pending_payout") return row
  // Accepted by the provider: never sent again while it is on its way.
  if (row.status === "processing" && row.provider_refund_id) return row
  if (row.status === "processing" && now.getTime() - new Date(row.updated_at).getTime() < IN_FLIGHT_MS) return row
  if (row.attempts >= MAX_REFUND_ATTEMPTS && row.status === "failed") return row
  const attempts = row.attempts + 1
  if (!row.payment_id) {
    await care.updatePackageRefunds({ id: row.id, status: "failed", attempts, error: "No online payment with enough left to refund on this order." })
    return { ...row, status: "failed", attempts }
  }
  await care.updatePackageRefunds({ id: row.id, status: "processing", attempts })
  try {
    const payments = container.resolve(Modules.PAYMENT)
    const amount = Number(row.amount)
    const key = refundKey(row.id, row.rounds)
    const payment = await payments.refundPayment({ payment_id: row.payment_id, amount, idempotency_key: key, note: `${row.kind} ${row.source_id}`, created_by: createdBy })
    const refund = ((payment as unknown as { refunds?: { id: string; idempotency_key?: string | null }[] }).refunds ?? []).find((r) => r.idempotency_key === key)
    // Shown on the package (seller order) in Medusa, once: a retry reuses the same refund.
    if (refund) {
      const orders = container.resolve(Modules.ORDER)
      const existing = await orders.listOrderTransactions({ order_id: row.order_id, reference: "refund", reference_id: refund.id } as never)
      if (!existing.length) await orders.addOrderTransactions({ order_id: row.order_id, amount: -amount, currency_code: row.currency_code, reference: "refund", reference_id: refund.id })
    }
    const atProvider = await refundAtProvider(payment, key)
    if (atProvider && atProvider.status !== "processed") {
      // Accepted, not paid yet. One that has already failed is picked up by the next check.
      const accepted = { status: "processing" as const, medusa_refund_id: refund?.id ?? null, provider_refund_id: atProvider.id }
      await care.updatePackageRefunds({ id: row.id, ...accepted, provider_checked_at: atProvider.status === "failed" ? null : new Date(), error: null })
      return { ...row, ...accepted, attempts, error: null }
    }
    await care.updatePackageRefunds({ id: row.id, status: "refunded", medusa_refund_id: refund?.id ?? null, provider_refund_id: atProvider?.id ?? null, refunded_at: new Date(), error: null })
    // A return's refund that went through (now or on a retry) completes the return (#45).
    if (row.kind === "return") await markReturnRefunded(container, row.source_id)
    return { ...row, status: "refunded", attempts, medusa_refund_id: refund?.id ?? null }
  } catch (e) {
    const error = String((e as Error).message ?? e).slice(0, 500)
    // This key's refund failed at the provider: the next try needs a new one.
    const spent = error.includes(REFUND_FAILED_AT_PROVIDER)
    await care.updatePackageRefunds({ id: row.id, status: "failed", error, ...(spent ? { rounds: row.rounds + 1 } : {}) })
    logger.error(`Package refund ${row.id} (${row.kind} on ${row.order_id}) failed, attempt ${attempts}: ${error}`)
    return { ...row, status: "failed", attempts, error }
  }
}

/**
 * How the provider says the refund with this key stands: from its answer just
 * now, else asked again (a refund Medusa had already recorded isn't sent
 * twice). Null for providers that pay at once.
 */
async function refundAtProvider(payment: { provider_id: string; data?: Record<string, unknown> | null }, key: string): Promise<ProviderRefund | null> {
  const last = payment.data?.last_refund as ProviderRefund | undefined
  if (last?.receipt === key) return last
  const source = refundSources().find((s) => s.providerId === payment.provider_id)
  const paymentId = source?.paymentIdOf(payment.data)
  if (!source || !paymentId) return null
  const found = await source.find(paymentId, key)
  if (!found) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The payment provider doesn't list this refund. Check it in the provider's dashboard.")
  return found
}

/** Job: failed refunds (fewer than 5 attempts) and ones whose run died are sent again. */
export async function retryPackageRefunds(container: MedusaContainer, { now = new Date(), max = 50 } = {}) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const stale = new Date(now.getTime() - IN_FLIGHT_MS)
  const rows = (await care.listPackageRefunds(
    { method: "original", $or: [{ status: ["failed", "pending"], attempts: { $lt: MAX_REFUND_ATTEMPTS } }, { status: "processing", provider_refund_id: null, updated_at: { $lt: stale } }] } as never,
    { select: ["id"], order: { updated_at: "ASC" }, take: max }
  )) as unknown as { id: string }[]
  let refunded = 0
  let failed = 0
  for (const r of rows) {
    const out = await issuePackageRefund(container, r.id, { now })
    if (out?.status === "refunded") refunded++
    else if (out?.status === "failed") failed++
  }
  return { refunded, failed }
}

/** Ops paid a COD return's refund to the shopper's UPI ID (#45): recorded with their payout reference. */
export async function markPayoutPaid(container: MedusaContainer, refundId: string, reference: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [row] = (await care.listPackageRefunds({ id: refundId }, { take: 1 })) as unknown as PackageRefundRow[]
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Refund not found.")
  if (row.status !== "pending_payout") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only a refund waiting for a UPI payout can be marked paid.")
  await care.updatePackageRefunds({ id: row.id, status: "refunded", payout_reference: reference, refunded_at: new Date() })
  // Paid outside Medusa's payments, so the audit trail (#49) hears it from here.
  await announceRefund(container, { key: row.id, entity_type: "package_refund", entity_id: row.id, after: { amount: Number(row.amount), currency_code: row.currency_code, provider: "upi_payout", for: `${row.kind} ${row.source_id}` } })
  if (row.kind === "return") await markReturnRefunded(container, row.source_id)
  return { id: row.id, status: "refunded" as const }
}

/** GET /admin/v1/package-refunds query. */
export const ListPackageRefunds = z
  .object({
    status: z.enum(["pending", "processing", "refunded", "failed", "pending_payout"]).optional(),
    order_id: z.string().regex(/^order_[A-Za-z0-9]{1,60}$/).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
