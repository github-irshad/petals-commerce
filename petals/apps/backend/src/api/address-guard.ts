import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { STATE_CODES, stateFromGstin, zGstin } from "../lib/indian-ids"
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

/*
 * Addresses on a bag (#174): POST /store/carts and /store/carts/:id. Medusa
 * accepts any address there; ours must be Indian too. Fields are checked
 * when present (checkout fills them all), the state is stored as its
 * two-letter code, and the only extra allowed is a GSTIN on the billing
 * address (for a business invoice), registered in the billing state. A
 * billing address is always sent whole.
 */
const cartFields = {
  first_name: plain(60),
  last_name: opt(60),
  company: opt(120),
  phone: z.union([IndianMobile, z.literal(""), z.null()]).optional(),
  address_1: plain(200),
  address_2: opt(120),
  city: plain(60),
  province: z
    .string()
    .trim()
    .toUpperCase()
    .transform((v) => v.replace(/^IN-/, ""))
    .pipe(z.enum(STATE_CODES as [string, ...string[]], "Choose the state.")),
  postal_code: z.string().trim().regex(/^[1-9]\d{5}$/, "Enter a 6-digit PIN code."),
  country_code: z.string().trim().toLowerCase().pipe(z.literal("in", "We deliver within India only.")),
}
const ShippingAddress = z.object(cartFields).partial().strict()
// Billing goes on the invoice: always sent whole (Medusa merges partial
// address updates, so a GSTIN could otherwise end up beside a state it was
// never checked against). A GSTIN must be registered in the billing state.
const BillingAddress = z
  .object({ ...cartFields, metadata: z.object({ gstin: z.union([zGstin, z.null()]).optional() }).strict().optional() })
  .partial()
  .required({ first_name: true, address_1: true, city: true, province: true, postal_code: true, country_code: true })
  .strict()
  .superRefine((a, ctx) => {
    const gstin = a.metadata?.gstin
    if (gstin && stateFromGstin(gstin) !== a.province) {
      ctx.addIssue({ code: "custom", path: ["metadata", "gstin"], message: "This GSTIN is registered in a different state from the billing address." })
    }
  })
  // No GSTIN sent: clear any stored one rather than keep it unchecked.
  .transform((a) => ({ ...a, metadata: { gstin: a.metadata?.gstin ?? null } }))

export function cartAddresses(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const body = ((req as { validatedBody?: unknown }).validatedBody ?? req.body ?? {}) as Record<string, unknown>
  const out: Record<string, unknown> = { ...body }
  for (const [key, schema] of [["shipping_address", ShippingAddress], ["billing_address", BillingAddress]] as const) {
    const raw = body[key]
    if (raw === undefined || raw === null) continue
    if (typeof raw !== "object") {
      res.status(400).json({ type: "invalid_data", message: "Please check the address.", field: key })
      return
    }
    const clean = Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, v]) => v !== undefined))
    const parsed = (schema as z.ZodTypeAny).safeParse(clean)
    if (!parsed.success) {
      const first = parsed.error.issues[0]
      res.status(400).json({ type: "invalid_data", message: first?.message ?? "Please check the address.", field: [key, ...(first?.path ?? [])].join(".") })
      return
    }
    out[key] = parsed.data
  }
  ;(req as { validatedBody?: unknown }).validatedBody = out
  // Also on the raw body, so the checked addresses win even if Medusa ever
  // validated after this middleware.
  req.body = out
  next()
}

/*
 * Medusa's store cart routes return whatever address fields are asked for
 * (?fields=*billing_address includes metadata). The GSTIN on a bag's billing
 * address is shown only to its signed-in owner (GET
 * /store/v1/carts/:id/billing), so every /store/carts and /store/orders
 * response (orders copy the bag's addresses) drops address metadata,
 * whichever fields were requested.
 */
const ADDRESS_KEYS = new Set(["shipping_address", "billing_address"])

/** Removes metadata from every shipping/billing address anywhere in a response body (e.g. a deleted line item's `parent` cart). */
export function stripAddressMetadata(value: unknown, depth = 0): void {
  if (!value || typeof value !== "object" || depth > 8) return
  if (Array.isArray(value)) {
    for (const v of value) stripAddressMetadata(v, depth + 1)
    return
  }
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (ADDRESS_KEYS.has(key) && v && typeof v === "object" && !Array.isArray(v)) delete (v as Record<string, unknown>).metadata
    stripAddressMetadata(v, depth + 1)
  }
}

export function hideCartAddressMetadata(_req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const json = res.json.bind(res)
  res.json = ((body: unknown) => {
    stripAddressMetadata(body)
    return json(body)
  }) as typeof res.json
  next()
}

/*
 * Keys starting with `sbm_` in bag and line metadata are ours (order
 * grouping, ADR-007): Medusa copies bag and line metadata onto the order,
 * so shoppers may not set them.
 */
export function noReservedMetadata(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const body = ((req as { validatedBody?: unknown }).validatedBody ?? req.body ?? {}) as { metadata?: unknown; items?: { metadata?: unknown }[] }
  const reserved = (m: unknown) => !!m && typeof m === "object" && Object.keys(m as object).some((k) => k.toLowerCase().startsWith("sbm_"))
  if (reserved(body.metadata) || (Array.isArray(body.items) && body.items.some((i) => reserved(i?.metadata)))) {
    res.status(400).json({ type: "invalid_data", message: "That information can't be saved on a bag." })
    return
  }
  next()
}
