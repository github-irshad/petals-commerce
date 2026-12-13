import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { apiDocsEnabled, DOCS_JS } from "../../../lib/api-docs"

/** GET /docs/ui.js: starts Swagger UI (a file, so /docs needs no inline script). */
export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  if (!apiDocsEnabled()) return void res.status(404).json({ message: "Not found." })
  res.setHeader("Content-Type", "text/javascript; charset=utf-8")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.status(200).send(DOCS_JS)
}
