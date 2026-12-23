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

// Report a problem (#185): up to 3 photos ("photos") and the form's six short text fields.
const ticketParser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 3, fields: 6, fieldSize: 8 * 1024, parts: 9 },
}).array("photos", 3)

/** Parses a ticket: text fields into req.body, photos into req.files, in memory. */
export function ticketUpload(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  ticketParser(req as never, res as never, (error?: unknown) => {
    if (!error) return next()
    const code = (error as { code?: string }).code
    const message =
      code === "LIMIT_FILE_SIZE"
        ? "Photos can be up to 10 MB each."
        : code === "LIMIT_FILE_COUNT" || code === "LIMIT_UNEXPECTED_FILE"
          ? "Add up to 3 photos in the 'photos' field."
          : "The form couldn't be read. Please try again."
    next(new MedusaError(MedusaError.Types.INVALID_DATA, message))
  })
}

const photosParser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 8, fields: 2, fieldSize: 256, parts: 10 },
}).array("files", 8)

/** Parses up to 8 product photos (field "files") into req.files, in memory. */
export function productPhotosUpload(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  photosParser(req as never, res as never, (error?: unknown) => {
    if (!error) return next()
    const code = (error as { code?: string }).code
    const message =
      code === "LIMIT_FILE_SIZE"
        ? "Photos can be up to 10 MB each."
        : code === "LIMIT_FILE_COUNT" || code === "LIMIT_UNEXPECTED_FILE"
          ? "Upload up to 8 photos at a time in the 'files' field."
          : "The upload couldn't be read. Please try again."
    next(new MedusaError(MedusaError.Types.INVALID_DATA, message))
  })
}
