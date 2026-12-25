import type { MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { documentPdf, packageDocuments } from "./issue"

/** Sends the package's GST invoice PDF (decrypted from private storage). The caller has checked who may see it. */
export async function sendInvoicePdf(container: MedusaContainer, orderId: string, res: MedusaResponse) {
  const { invoice } = await packageDocuments(container, orderId)
  if (!invoice) throw new MedusaError(MedusaError.Types.NOT_FOUND, "There's no invoice for this package yet. It is issued when the package ships.")
  const pdf = await documentPdf(container, "invoice", invoice)
  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `attachment; filename="invoice-${invoice.number.replace(/[^A-Za-z0-9-]/g, "-")}.pdf"`)
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Cache-Control", "private, no-store")
  res.status(200).send(pdf)
}
