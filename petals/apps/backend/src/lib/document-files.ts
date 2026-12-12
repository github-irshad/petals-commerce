import { MedusaError } from "@medusajs/framework/utils"
import { inflateSync } from "node:zlib"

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
    if (pdfHasActiveContent(buf)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "This PDF contains scripts, attachments or encryption. Please upload a plain scan or a photo."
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

const ACTIVE = /\/(JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|OpenAction|AA|RichMedia|XFA|SubmitForm|ImportData|GoToR|GoToE|Encrypt)\b/
const MAX_INFLATED_BYTES = 50 * 1024 * 1024

/** Decodes PDF name escapes ("/Java#53cript" → "/JavaScript"). */
const decodeNames = (text: string) => text.replace(/#([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))

/**
 * Looks for scripts, actions, attachments and encryption in a PDF: in the
 * raw text (with name escapes decoded) and inside every Flate-compressed
 * stream, including object streams. Encrypted PDFs are refused because
 * they can't be inspected. A best-effort filter: files are also only ever
 * served to admins as downloads (attachment, nosniff, sandbox CSP), and
 * full re-rendering of PDFs is a later hardening step.
 */
export function pdfHasActiveContent(buf: Buffer): boolean {
  const raw = buf.toString("latin1")
  if (ACTIVE.test(decodeNames(raw))) return true
  let inflated = 0
  const streams = /stream\r?\n/g
  let match: RegExpExecArray | null
  while ((match = streams.exec(raw))) {
    const start = match.index + match[0].length
    const end = raw.indexOf("endstream", start)
    if (end < 0) break
    try {
      const out = inflateSync(buf.subarray(start, end), { maxOutputLength: MAX_INFLATED_BYTES })
      inflated += out.length
      if (inflated > MAX_INFLATED_BYTES) return true // decompression bomb
      if (ACTIVE.test(decodeNames(out.toString("latin1")))) return true
    } catch {
      // Not Flate data (images, fonts with other filters): nothing to scan.
    }
    streams.lastIndex = end
  }
  return false
}
