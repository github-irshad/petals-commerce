import { MedusaError } from "@medusajs/framework/utils"

/**
 * Checks an uploaded document by its bytes, never by its name or the
 * browser's content type (CLAUDE.md: check type and size, never trust file
 * names). Allowed: PDF, JPEG, PNG, WebP up to 10 MB. PDFs with scripts,
 * launch actions or embedded files are refused.
 */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024

export type DocumentKind = { mime: "application/pdf" | "image/jpeg" | "image/png" | "image/webp"; ext: string }

export function detectDocument(buf: Buffer): DocumentKind {
  if (buf.length === 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The file is empty.")
  }
  if (buf.length > MAX_DOCUMENT_BYTES) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Files can be up to 10 MB.")
  }
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") {
    const text = buf.toString("latin1")
    if (/\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA|RichMedia|XFA)\b/.test(text)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "This PDF contains scripts or attachments. Please upload a plain scan or a photo."
      )
    }
    return { mime: "application/pdf", ext: "pdf" }
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" }
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: "image/png", ext: "png" }
  }
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") {
    return { mime: "image/webp", ext: "webp" }
  }
  throw new MedusaError(MedusaError.Types.INVALID_DATA, "Upload a PDF or a photo (JPG, PNG or WebP).")
}
