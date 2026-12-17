import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import { updateProfile, type UpdateProfile } from "../../../../../lib/shopper-profile"

/** POST /store/v1/account/profile (#162): name, email (unconfirmed), birthday, sizes, message preferences. Own account only. */
export async function POST(req: AuthenticatedMedusaRequest<z.infer<typeof UpdateProfile>>, res: MedusaResponse) {
  await updateProfile(req.scope, req.auth_context.actor_id, req.validatedBody)
  res.json({ saved: true })
}
