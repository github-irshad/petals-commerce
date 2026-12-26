import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { completeSignup, type CompleteSignup } from "../../../../../../lib/shopper-otp"
import { signInFrom } from "../../../../../../lib/shopper-session"
import type { z } from "@medusajs/framework/zod"

/** POST /store/v1/auth/otp/signup: finish sign-up for a verified new number (#33). */
export async function POST(req: MedusaStoreRequest<z.infer<typeof CompleteSignup>>, res: MedusaResponse) {
  res.status(201).json(await completeSignup(req.scope, req.validatedBody, await signInFrom(req)))
}
