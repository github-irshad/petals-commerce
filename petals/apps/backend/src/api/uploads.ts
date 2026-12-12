import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import multer from "multer"
import { MAX_DOCUMENT_BYTES } from "../lib/document-files"

// One file, kept in memory (never written to disk), small text fields only.
const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1, fields: 5, fieldSize: 1024, parts: 7 },
}).single("file")

/** Parses a single-document multipart upload into req.file and req.body. */
export function documentUpload(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  parser(req as never, res as never, (error?: unknown) => {
    if (!error) return next()
    const code = (error as { code?: string }).code
    const message =
      code === "LIMIT_FILE_SIZE"
        ? "Files can be up to 10 MB."
        : code === "LIMIT_UNEXPECTED_FILE" || code === "LIMIT_FILE_COUNT"
          ? "Upload one file in the 'file' field."
          : "The upload couldn't be read. Please try again."
    next(new MedusaError(MedusaError.Types.INVALID_DATA, message))
  })
}
