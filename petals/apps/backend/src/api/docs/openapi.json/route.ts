import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { apiDocsEnabled, readApiSpec } from "../../../lib/api-docs"

/** GET /docs/openapi.json: the spec behind the Swagger page. */
export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  const spec = apiDocsEnabled() ? readApiSpec() : null
  if (!spec) return void res.status(404).json({ message: "Not found." })
  res.setHeader("Content-Type", "application/json; charset=utf-8")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Cache-Control", "no-store")
  res.status(200).send(spec)
}
