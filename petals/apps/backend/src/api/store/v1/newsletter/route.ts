import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { signUp } from "../../../../lib/newsletter"

/**
 * POST /store/v1/newsletter: weekly picks sign-up (#94). Sends a confirm
 * link (double opt-in). Always 202 with the same body, known email or not.
 * Turnstile and a rate limit run in the middlewares.
 */
export async function POST(req: MedusaStoreRequest<{ email: string }>, res: MedusaResponse) {
  const channel = req.publishable_key_context?.sales_channel_ids?.[0]
  if (!channel) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This store can't take sign-ups.")
  await signUp(req.scope, req.validatedBody.email, channel)
  res.status(202).json({ ok: true })
}
