import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { verifyCode } from "../../../../../../lib/shopper-otp"
import { signInFrom } from "../../../../../../lib/shopper-session"

/**
 * POST /store/v1/auth/otp/verify (#33): { token } for a known number, or
 * { signup_ticket } for a new one. Three wrong codes lock the number for 15 minutes.
 */
export async function POST(req: MedusaStoreRequest<{ phone: string; code: string }>, res: MedusaResponse) {
  res.json(await verifyCode(req.scope, req.validatedBody.phone, req.validatedBody.code, await signInFrom(req)))
}
