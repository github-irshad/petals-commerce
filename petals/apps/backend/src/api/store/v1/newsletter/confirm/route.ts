import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { confirm } from "../../../../../lib/newsletter"

/** POST /store/v1/newsletter/confirm: the link in the sign-up email (#94). */
export async function POST(req: MedusaStoreRequest<{ token: string }>, res: MedusaResponse) {
  res.json({ confirmed: await confirm(req.scope, req.validatedBody.token) })
}
