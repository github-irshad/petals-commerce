import { z } from "@medusajs/framework/zod"

const jsonObject = z.record(z.string(), z.unknown())

// Whitelist of fields an admin can change. `handle` is fixed after creation.
export const AdminUpdateBrandConfig = z
  .object({
    name: z.string().trim().min(1).max(120),
    domain: z.string().trim().max(253).nullable(),
    theme_key: z.string().trim().min(1).max(60),
    return_window_days: z.number().int().min(0).max(365),
    return_rules: jsonObject.nullable(),
    shipping_rules: jsonObject.nullable(),
    cod_enabled: z.boolean(),
    announcement: z.string().trim().max(120).regex(/^[^<>]*$/, "Use plain text.").nullable(),
    support_email: z.email().nullable(),
    support_phone: z.string().trim().max(20).nullable(),
    grievance_officer: z
      .object({
        name: z.string().trim().max(120),
        email: z.email(),
        address: z.string().trim().max(500),
      })
      .nullable(),
    notification_templates: jsonObject.nullable(),
  })
  .partial()
  .strict()

export type AdminUpdateBrandConfigType = z.infer<typeof AdminUpdateBrandConfig>
