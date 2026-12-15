import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { unsubscribe } from "../../../../../lib/newsletter"

/** POST /store/v1/newsletter/unsubscribe: the link in every newsletter email (#94). */
export async function POST(req: MedusaStoreRequest<{ token: string }>, res: MedusaResponse) {
  res.json({ unsubscribed: await unsubscribe(req.scope, req.validatedBody.token) })
}
