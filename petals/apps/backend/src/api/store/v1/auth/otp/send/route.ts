import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { sendCode } from "../../../../../../lib/shopper-otp"

/** POST /store/v1/auth/otp/send: text a sign-in code to a mobile number (#33). Same reply for new and known numbers. */
export async function POST(req: MedusaStoreRequest<{ phone: string }>, res: MedusaResponse) {
  res.status(202).json(await sendCode(req.scope, req.validatedBody.phone))
}
