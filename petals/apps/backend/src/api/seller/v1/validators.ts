import { z } from "@medusajs/framework/zod"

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

// Email confirmation code (board #201)
export const SellerEmailVerify = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code.") }).strict()

export type SellerEmailVerifyType = z.infer<typeof SellerEmailVerify>
