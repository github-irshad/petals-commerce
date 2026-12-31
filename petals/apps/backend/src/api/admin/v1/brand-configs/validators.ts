import { z } from "@medusajs/framework/zod"
import { ShippingRules } from "../../../../lib/delivery/rules"
import { DispatchRules } from "../../../../lib/dispatch"
import { CodRules } from "../../../../lib/cod"

const jsonObject = z.record(z.string(), z.unknown())
const homeText = (max: number) => z.string().trim().min(1).max(max).regex(/^[^<>]*$/, "Use plain text.").optional()
const plainText = (max: number) => z.string().trim().min(1).max(max).regex(/^[^<>]*$/, "Use plain text.")
const imageUrl = z
  .string()
  .trim()
  .max(500)
  .regex(/^(https:\/\/[^\s"'<>]+|\/static\/[A-Za-z0-9._\-/]+)$/, "Use an https link to the photo.")
  .optional()

// Whitelist of fields an admin can change. `handle` is fixed after creation.
export const AdminUpdateBrandConfig = z
  .object({
    name: z.string().trim().min(1).max(120),
    domain: z.string().trim().max(253).nullable(),
    // Who runs the shop, shown to shoppers (EC-282)
    legal_name: plainText(200).nullable(),
    head_office_address: plainText(500).nullable(),
    branch_addresses: z.array(plainText(500)).max(20).nullable(),
    theme_key: z.string().trim().min(1).max(60),
    return_window_days: z.number().int().min(0).max(365),
    return_rules: jsonObject.nullable(),
    // Delivery zones, slabs and blocked PIN codes (#87, PRD §5 Delivery); checked in full so the cart can always read them.
    shipping_rules: ShippingRules.nullable(),
    // Platform holidays (#116): no dispatch deadlines run on these days.
    dispatch_rules: DispatchRules.nullable(),
    cod_enabled: z.boolean(),
    // Devices a shopper can be signed in on at once (#206)
    max_shopper_sessions: z.number().int().min(1).max(20),
    // Cash on delivery fee and order limit in ₹ (#89)
    cod_rules: CodRules.nullable(),
    announcement: z.string().trim().max(120).regex(/^[^<>]*$/, "Use plain text.").nullable(),
    support_email: z.email().nullable(),
    support_phone: z.string().trim().max(20).nullable(),
    // WhatsApp chat for shoppers (#93): an Indian mobile, stored as +91 and 10 digits; null hides the link.
    support_whatsapp: z
      .string()
      .transform((v) => v.replace(/[\s()-]/g, "").replace(/^(\+91|91|0)(?=\d{10}$)/, ""))
      .pipe(z.string().regex(/^[6-9]\d{9}$/, "Enter an Indian mobile number for WhatsApp, e.g. +91 98470 12345."))
      .transform((v) => `+91${v}`)
      .nullable(),
    grievance_officer: z
      .object({
        name: z.string().trim().max(120),
        email: z.email(),
        address: z.string().trim().max(500),
        designation: plainText(120).nullable().optional(),
        phone: z.string().trim().regex(/^\+?[0-9 ()-]{6,20}$/, "Enter a phone number.").nullable().optional(),
      })
      .nullable(),
    notification_templates: jsonObject.nullable(),
    // Homepage words and photos (#94). Plain text; photos must be https (or our own /static path).
    homepage: z
      .object({
        hero_label: homeText(40),
        hero_heading: homeText(90),
        hero_text: homeText(300),
        hero_cta_label: homeText(30),
        hero_cta_href: z.string().trim().regex(/^\/[a-z0-9\-/?=&]*$/i, "Use a shop path such as /store or /categories/bags.").max(120).optional(),
        hero_image_url: imageUrl,
        meet_mike_heading: homeText(120),
        meet_mike_text: homeText(500),
        meet_mike_image_url: imageUrl,
        picks_title: homeText(60),
        newest_title: homeText(60),
      })
      .strict()
      .nullable(),
  })
  .partial()
  .strict()

export type AdminUpdateBrandConfigType = z.infer<typeof AdminUpdateBrandConfig>
