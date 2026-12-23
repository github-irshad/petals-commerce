import { MedusaError } from "@medusajs/framework/utils"
import sharp from "sharp"
import { sniffImage } from "./product-images"

/**
 * Photos and screenshots on a ticket (#185). Checked by their bytes (never
 * the name or the browser's type), decoded and written again as WebP, so
 * EXIF (GPS, camera), other metadata and anything hidden in the file are
 * dropped. Fitted inside 2000 × 2000 without enlarging; screenshots of any
 * size are fine. Stored encrypted in private storage (they can show an
 * address, a face or a payment screen).
 */
export const MAX_TICKET_PHOTO_BYTES = 10 * 1024 * 1024
const MAX_PIXELS = 50_000_000

export async function toTicketPhoto(buf: Buffer): Promise<Buffer> {
  if (!buf.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "One of the photos is empty.")
  if (buf.length > MAX_TICKET_PHOTO_BYTES) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Photos can be up to 10 MB each.")
  if (!sniffImage(buf)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Add photos or screenshots: JPG, PNG, WebP or AVIF.")
  try {
    return await sharp(buf, { failOn: "warning", limitInputPixels: MAX_PIXELS, autoOrient: true })
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer()
  } catch {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "We couldn't read one of the photos. Please try another one.")
  }
}
