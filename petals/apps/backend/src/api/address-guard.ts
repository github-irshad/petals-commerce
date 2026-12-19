import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { STATE_CODES } from "../lib/indian-ids"
import { IndianMobile } from "../lib/shopper-otp"

/*
 * Saved addresses (board #164). Medusa's own address routes accept any
 * country and format; Selected by Mike ships within India only, so every
 * saved address must be an Indian one: 6-digit PIN, a state by its
 * two-letter code (what the GST provider reads), a +91 mobile. Runs after
 * Medusa has validated the body; also caps how many addresses one account
 * can keep.
 */
export const MAX_ADDRESSES = 20

const plain = (max: number) => z.string().trim().max(max).refine((v) => !/[<>]/.test(v), "Use plain text.")
const opt = (max: number) => z.union([plain(max), z.null()]).optional()

const fields = {
  address_name: opt(30),
  first_name: plain(60).pipe(z.string().min(1, "Enter the name for this address.")),
  last_name: opt(60),
  company: opt(120),
  phone: IndianMobile,
  address_1: plain(200).pipe(z.string().min(5, "Enter the house, street and area.")),
  address_2: opt(120),
  city: plain(60).pipe(z.string().min(2, "Enter the city.")),
  province: z.string().trim().toUpperCase().pipe(z.enum(STATE_CODES as [string, ...string[]], "Choose the state.")),
  postal_code: z.string().trim().regex(/^[1-9]\d{5}$/, "Enter a 6-digit PIN code."),
  country_code: z.string().trim().toLowerCase().pipe(z.literal("in", "We deliver within India only.")).optional(),
  is_default_shipping: z.boolean().optional(),
  is_default_billing: z.boolean().optional(),
}
// No metadata or other keys on saved addresses.
const NewAddress = z.object(fields).strict()
const AddressChange = z.object(fields).partial().strict()

function check(schema: z.ZodTypeAny, req: MedusaRequest, res: MedusaResponse): Record<string, unknown> | null {
  const raw = ((req as { validatedBody?: unknown }).validatedBody ?? req.body ?? {}) as Record<string, unknown>
  // Keys Medusa's own validation left empty (undefined) aren't values; drop them before the strict check.
  const body = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined))
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    res.status(400).json({ type: "invalid_data", message: first?.message ?? "Please check the address.", field: first?.path?.join(".") })
    return null
  }
  return parsed.data as Record<string, unknown>
}

export async function newIndianAddress(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const data = check(NewAddress, req, res)
  if (!data) return
  const customerId = (req as { auth_context?: { actor_id?: string } }).auth_context?.actor_id
  if (customerId) {
    const [, count] = await req.scope.resolve(Modules.CUSTOMER).listAndCountCustomerAddresses({ customer_id: customerId }, { select: ["id"], take: 1 })
    if (count >= MAX_ADDRESSES) {
      res.status(400).json({ type: "invalid_data", message: `You can save up to ${MAX_ADDRESSES} addresses. Remove one to add another.` })
      return
    }
  }
  ;(req as { validatedBody?: unknown }).validatedBody = { ...data, country_code: "in" }
  next()
}

export function changedIndianAddress(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const data = check(AddressChange, req, res)
  if (!data) return
  ;(req as { validatedBody?: unknown }).validatedBody = data.country_code ? { ...data, country_code: "in" } : data
  next()
}
