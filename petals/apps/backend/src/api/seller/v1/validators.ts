import { z } from "@medusajs/framework/zod"
import { GSTR1_FILES } from "../../../lib/gst-reports/files"
import { PackageFields, sizeTogether } from "../../../lib/package-size"

// Every list is paginated: 20 by default, 50 at most.
export const SellerListQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

export type SellerListQueryType = z.infer<typeof SellerListQuery>

// Notification channels (board #106)
export const SellerNotificationSettings = z
  .object({ channels: z.array(z.enum(["email", "whatsapp", "sms"])).min(1, "Keep at least one channel.").max(3) })
  .strict()

export type SellerNotificationSettingsType = z.infer<typeof SellerNotificationSettings>

// Working days, cut-off, packing time, holidays and vacation (board #116)
export { SaveDispatchSettings as SellerDispatchSettings, type SaveDispatchSettingsType as SellerDispatchSettingsType } from "../../../lib/dispatch"

// Email confirmation code (board #201)
export const SellerEmailVerify = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code.") }).strict()

export type SellerEmailVerifyType = z.infer<typeof SellerEmailVerify>

// Seller agreement (board #103)
export const SellerAcceptAgreement = z
  .object({
    version: z.string().trim().min(1).max(20),
    signed_name: z.string().trim().min(2, "Type your full name as your signature.").max(120),
    agree: z.literal(true, { message: "Tick the box to accept the agreement." }),
  })
  .strict()

export type SellerAcceptAgreementType = z.infer<typeof SellerAcceptAgreement>

// Seller product create and edit (board #28). Plain text only: no HTML.
const plain = (max: number) =>
  z.string().trim().max(max).refine((v) => !/[<>]/.test(v), "Use plain text: no < or > characters.")
const SKU = z.string().trim().regex(/^[A-Za-z0-9._-]{1,60}$/, "Use letters, numbers, dots, dashes or underscores.")
const PRICE = z.number().int("Use whole rupees.").min(1).max(1_000_000)
const QTY = z.number().int().min(0).max(100_000)

const SellerVariant = z
  .object({
    title: plain(80).pipe(z.string().min(1)),
    sku: SKU.optional(),
    options: z.record(z.string().max(40), z.string().max(40)),
    price: PRICE,
    quantity: QTY,
    // Packed weight (g) and size (cm), #207
    ...PackageFields,
  })
  .strict()
  .superRefine(sizeTogether)

export const SellerCreateProduct = z
  .object({
    title: plain(200).pipe(z.string().min(1, "Enter the product name.")),
    subtitle: plain(200).optional(),
    description: plain(5000).optional(),
    category_id: z.string().startsWith("pcat_").max(60),
    // HSN code: sets the GST rate on the invoice (4, 6 or 8 digits)
    hs_code: z.string().trim().regex(/^\d{4}(\d{2}){0,2}$/, "Enter a 4, 6 or 8 digit HSN code.").optional(),
    // "Why Mike might pick it": the seller's suggestion; Mike writes the real note (#84)
    pick_note: plain(70).optional(),
    options: z
      .array(z.object({ title: plain(40).pipe(z.string().min(1)), values: z.array(plain(40).pipe(z.string().min(1))).min(1).max(30) }).strict())
      .min(1)
      .max(3),
    variants: z.array(SellerVariant).min(1).max(100),
  })
  .strict()
  .superRefine((p, ctx) => {
    const titles = p.options.map((o) => o.title.toLowerCase())
    if (new Set(titles).size !== titles.length) ctx.addIssue({ code: "custom", path: ["options"], message: "Each option needs a different name." })
    p.variants.forEach((v, i) => {
      for (const o of p.options) {
        if (!o.values.includes(v.options[o.title])) {
          ctx.addIssue({ code: "custom", path: ["variants", i, "options"], message: `Choose a ${o.title} from the option values.` })
        }
      }
    })
    const combos = p.variants.map((v) => p.options.map((o) => v.options[o.title]).join("|"))
    if (new Set(combos).size !== combos.length) ctx.addIssue({ code: "custom", path: ["variants"], message: "Two variants have the same options." })
  })

// Fields a seller may change on a product (whitelist)
export const SellerUpdateProduct = z
  .object({
    hs_code: z.string().trim().regex(/^\d{4}(\d{2}){0,2}$/, "Enter a 4, 6 or 8 digit HSN code.").nullable().optional(),
    title: plain(200).pipe(z.string().min(1)).optional(),
    subtitle: plain(200).nullable().optional(),
    description: plain(5000).nullable().optional(),
    category_id: z.string().startsWith("pcat_").max(60).optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to change.")

export const SellerUpdateVariant = z
  .object({
    price: PRICE.optional(),
    quantity: QTY.optional(),
    sku: SKU.optional(),
    ...PackageFields,
  })
  .strict()
  .superRefine(sizeTogether)
  .refine((b) => Object.keys(b).length > 0, "Nothing to change.")

export type SellerCreateProductType = z.infer<typeof SellerCreateProduct>
export type SellerUpdateProductType = z.infer<typeof SellerUpdateProduct>
export type SellerUpdateVariantType = z.infer<typeof SellerUpdateVariant>

/** "You get" for prices typed in the add-product form (#120). */
export const SellerFeePreview = z
  .object({
    category_id: z.string().trim().min(1).max(60),
    prices: z.array(z.number().min(1).max(10_000_000)).min(1).max(100),
  })
  .strict()
export type SellerFeePreviewType = z.infer<typeof SellerFeePreview>

// GSTR-1 sales reports (board #124)
const MONTH = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Choose a month, like 2026-12.")
export const SellerGstr1Query = z.object({ month: MONTH }).strict()
export type SellerGstr1QueryType = z.infer<typeof SellerGstr1Query>
export const SellerGstr1FileQuery = z.object({ month: MONTH, table: z.enum(GSTR1_FILES) }).strict()
export type SellerGstr1FileQueryType = z.infer<typeof SellerGstr1FileQuery>

// Return review (board #127)
export { SellerReturnDecision } from "../../../lib/order-care/returns"
export { SellerReturnsQuery } from "../../../lib/order-care/seller-returns"
