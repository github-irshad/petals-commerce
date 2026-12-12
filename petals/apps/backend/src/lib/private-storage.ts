import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * Private file storage (KYC documents now; invoices and lab report originals
 * later). Provider-neutral (ADR-003): any S3-compatible store (MinIO locally,
 * Cloudflare R2 later) or an in-memory store for tests. Files are never
 * public; they are read only through admin routes. Contents are encrypted
 * before upload (src/lib/sensitive-data.ts).
 */
export interface PrivateStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>
  get(key: string): Promise<Buffer>
  delete(key: string): Promise<void>
}

const TIMEOUT_MS = 15_000

class S3PrivateStorage implements PrivateStorage {
  private client: S3Client
  constructor(private bucket: string) {
    this.client = new S3Client({
      region: process.env.PRIVATE_STORAGE_REGION || "auto",
      endpoint: process.env.PRIVATE_STORAGE_ENDPOINT,
      forcePathStyle: process.env.PRIVATE_STORAGE_FORCE_PATH_STYLE !== "false",
      credentials: {
        accessKeyId: process.env.PRIVATE_STORAGE_ACCESS_KEY_ID ?? "",
        secretAccessKey: process.env.PRIVATE_STORAGE_SECRET_ACCESS_KEY ?? "",
      },
    })
  }
  async put(key: string, body: Buffer, contentType: string) {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
      { abortSignal: AbortSignal.timeout(TIMEOUT_MS) }
    )
  }
  async get(key: string) {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return Buffer.from(await res.Body!.transformToByteArray())
  }
  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }), {
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    })
  }
}

class MemoryPrivateStorage implements PrivateStorage {
  private files = new Map<string, Buffer>()
  async put(key: string, body: Buffer) {
    this.files.set(key, Buffer.from(body))
  }
  async get(key: string) {
    const file = this.files.get(key)
    if (!file) throw new MedusaError(MedusaError.Types.NOT_FOUND, "File not found.")
    return file
  }
  async delete(key: string) {
    this.files.delete(key)
  }
  /** For tests: the raw stored bytes. */
  raw(key: string) {
    return this.files.get(key)
  }
}

let instance: PrivateStorage | null = null

export function getPrivateStorage(): PrivateStorage {
  if (instance) return instance
  const driver = process.env.PRIVATE_STORAGE_DRIVER || (process.env.NODE_ENV === "test" ? "memory" : "s3")
  if (driver === "memory") {
    if (process.env.NODE_ENV === "production") {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "In-memory file storage can't be used in production.")
    }
    instance = new MemoryPrivateStorage()
  } else {
    const bucket = process.env.PRIVATE_STORAGE_BUCKET
    if (!bucket || !process.env.PRIVATE_STORAGE_ENDPOINT) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Private file storage is not configured.")
    }
    instance = new S3PrivateStorage(bucket)
  }
  return instance
}
