import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { apiDocsEnabled, DOCS_CSP, DOCS_HTML } from "../../lib/api-docs"

/** GET /docs: Swagger page for our custom API (off in production unless API_DOCS_ENABLED=true). */
export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  if (!apiDocsEnabled()) return void res.status(404).json({ message: "Not found." })
  res.setHeader("Content-Type", "text/html; charset=utf-8")
  res.setHeader("Content-Security-Policy", DOCS_CSP)
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Cache-Control", "no-store")
  res.status(200).send(DOCS_HTML)
}
