import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import { parcelProblems, type ListParcelProblems } from "../../../../lib/shipping/parcel-problems"

/** GET /admin/v1/parcel-problems?limit=&offset= (EC-309): parcels the courier reports a problem with. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await parcelProblems(req.scope, req.validatedQuery as z.infer<typeof ListParcelProblems>))
}
