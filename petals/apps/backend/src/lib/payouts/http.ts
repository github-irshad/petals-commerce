import type { MedusaResponse } from "@medusajs/framework/http"

export function sendCsv(res: MedusaResponse, { filename, csv }: { filename: string; csv: string }) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`)
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Cache-Control", "private, no-store")
  res.status(200).send(csv)
}
