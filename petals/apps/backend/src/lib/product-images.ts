import { MedusaError } from "@medusajs/framework/utils"
import sharp from "sharp"

/**
 * Product photos (board #30, CLAUDE.md "re-encode images, never trust file
 * names"). Every image is decoded and written again as WebP: metadata and
 * anything hidden in the file are dropped, EXIF rotation is applied, and it
 * is resized to fit 2000 × 2500 (the 4:5 source size in the design system)
 * without enlarging. The stored name is generated, never the uploaded one.
 */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_PIXELS = 50_000_000
const MIN_EDGE = 600

type Kind = "jpeg" | "png" | "webp" | "avif" | null

/** Image type from the file's first bytes (the name and browser type are ignored). */
export function sniffImage(buf: Buffer): Kind {
  if (buf.length < 12) return null
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg"
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png"
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "webp"
  if (buf.subarray(4, 12).toString("latin1").startsWith("ftypavi")) return "avif"
  return null
}

/** Declared or detected as an image (SVG counts, and is refused: it can carry scripts). */
export function isImageUpload(mimeType: string | undefined, buf: Buffer): boolean {
  return (mimeType ?? "").toLowerCase().startsWith("image/") || sniffImage(buf) !== null
}

export async function toProductWebp(buf: Buffer): Promise<{ buffer: Buffer; width: number; height: number }> {
  if (buf.length > MAX_IMAGE_BYTES) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Photos can be up to 10 MB.")
  }
  if (!sniffImage(buf)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Upload a photo: JPG, PNG, WebP or AVIF.")
  }
  try {
    const out = await sharp(buf, { failOn: "warning", limitInputPixels: MAX_PIXELS, autoOrient: true })
      .resize({ width: 2000, height: 2500, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true })
    if (Math.max(out.info.width, out.info.height) < MIN_EDGE) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Photos need to be at least ${MIN_EDGE} pixels on the longer side.`)
    }
    return { buffer: out.data, width: out.info.width, height: out.info.height }
  } catch (e) {
    if (e instanceof MedusaError) throw e
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "We couldn't read this photo. Please try another one.")
  }
}
