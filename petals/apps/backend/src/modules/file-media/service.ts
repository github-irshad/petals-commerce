import { AbstractFileProviderService, MedusaError } from "@medusajs/framework/utils"

const PASS_THROUGH = new Set(["text/csv", "application/csv", "application/vnd.ms-excel"])
import type { FileTypes, Logger } from "@medusajs/framework/types"
import { randomUUID } from "node:crypto"
import { S3FileService } from "@medusajs/file-s3/dist/services/s3-file"
import { LocalFileService } from "@medusajs/file-local/dist/services/local-file"
import { isImageUpload, toProductWebp } from "../../lib/product-images"

type Options =
  | { driver: "s3"; s3: ConstructorParameters<typeof S3FileService>[1] }
  | { driver: "local"; local?: ConstructorParameters<typeof LocalFileService>[1] }

/**
 * The File Module provider for public media (board #30, ADR-003): stores in
 * any S3-compatible bucket (MinIO locally, Cloudflare R2 later) or on disk,
 * and turns every image into a safe WebP before it is stored. The only
 * other files allowed are CSV (admin imports and exports), stored under a
 * generated name; everything else is refused.
 */
class MediaFileService extends AbstractFileProviderService {
  static identifier = "media"
  private inner: S3FileService | LocalFileService

  constructor({ logger }: { logger: Logger }, options: Options) {
    super()
    this.inner = options.driver === "s3" ? new S3FileService({ logger }, options.s3) : new LocalFileService({}, options.local ?? {})
  }

  async upload(file: FileTypes.ProviderUploadFileDTO): Promise<FileTypes.ProviderFileResultDTO> {
    const raw = Buffer.from(file.content, "base64")
    if (!isImageUpload(file.mimeType, raw)) {
      // Only CSV (admin product imports and exports) may be stored as-is;
      // anything else (HTML, JS, PDF...) never reaches the public bucket.
      if (!PASS_THROUGH.has((file.mimeType ?? "").toLowerCase()) || !/\.csv$/i.test(file.filename)) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "Only photos (JPG, PNG, WebP, AVIF) and CSV files can be uploaded.")
      }
      return this.inner.upload({ ...file, filename: `imports/${randomUUID()}.csv`, mimeType: "text/csv" })
    }
    const { buffer } = await toProductWebp(raw)
    return this.inner.upload({
      ...file,
      // Generated name; the uploaded one is never used.
      filename: `products/${randomUUID()}.webp`,
      mimeType: "image/webp",
      content: buffer.toString("base64"),
    })
  }

  delete(files: FileTypes.ProviderDeleteFileDTO | FileTypes.ProviderDeleteFileDTO[]) {
    return this.inner.delete(files)
  }
  getPresignedDownloadUrl(file: FileTypes.ProviderGetFileDTO) {
    return this.inner.getPresignedDownloadUrl(file)
  }
  getPresignedUploadUrl(file: FileTypes.ProviderGetPresignedUploadUrlDTO) {
    return this.inner.getPresignedUploadUrl(file)
  }
  getUploadStream(file: FileTypes.ProviderUploadStreamDTO) {
    return this.inner.getUploadStream(file)
  }
  getDownloadStream(file: FileTypes.ProviderGetFileDTO) {
    return this.inner.getDownloadStream(file)
  }
  getAsBuffer(file: FileTypes.ProviderGetFileDTO) {
    return this.inner.getAsBuffer(file)
  }
}

export default MediaFileService
