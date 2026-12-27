import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { runPayouts } from "../../../../../lib/payouts/run"

/** POST /admin/v1/payouts/run: the nightly run, now (#121). Safe to repeat: it pays each seller once a day. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ run: await runPayouts(req.scope) })
}
