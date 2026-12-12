import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * App-level encryption for seller KYC and bank data (GSTIN, PAN, account
 * numbers). AES-256-GCM with a random IV per value; a keyed HMAC gives a
 * stable lookup hash for duplicate checks without storing the plain value.
 * Key: SELLER_DATA_KEY, 32 bytes base64. See ADR-005.
 */
const VERSION = "v1"

function key(): Buffer {
  const raw = process.env.SELLER_DATA_KEY
  if (!raw) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Seller data encryption is not configured.")
  }
  const buf = Buffer.from(raw, "base64")
  if (buf.length !== 32) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "SELLER_DATA_KEY must be 32 bytes (base64).")
  }
  return buf
}

/** Encrypts a value: "v1:<iv>:<tag>:<ciphertext>" (base64 parts). */
export function encrypt(plain: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key(), iv)
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv.toString("base64"), tag.toString("base64"), data.toString("base64")].join(":")
}

export function decrypt(payload: string): string {
  const [version, iv, tag, data] = payload.split(":")
  if (version !== VERSION || !iv || !tag || !data) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Unreadable encrypted value.")
  }
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"))
  decipher.setAuthTag(Buffer.from(tag, "base64"))
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8")
}

/** Keyed hash for "is this GSTIN already used?" lookups. */
export function lookupHash(plain: string): string {
  return createHmac("sha256", key()).update(`lookup:${plain}`).digest("hex")
}

/** Last 4 characters, for display ("••••1234"). */
export function last4(plain: string): string {
  return plain.slice(-4)
}

const FILE_MAGIC = Buffer.from("SBMF1")

function fileKey(): Buffer {
  // A separate key for file contents, derived from SELLER_DATA_KEY.
  return Buffer.from(hkdfSync("sha256", key(), Buffer.alloc(0), "sbm-private-files-v1", 32))
}

/**
 * Encrypts file bytes: "SBMF1" | iv(12) | tag(16) | ciphertext. The storage
 * key is bound as associated data, so a file moved to another key (another
 * seller's document) no longer decrypts.
 */
export function encryptFile(plain: Buffer, storageKey: string): Buffer {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", fileKey(), iv)
  cipher.setAAD(Buffer.from(storageKey, "utf8"))
  const data = Buffer.concat([cipher.update(plain), cipher.final()])
  return Buffer.concat([FILE_MAGIC, iv, cipher.getAuthTag(), data])
}

export function decryptFile(sealed: Buffer, storageKey: string): Buffer {
  if (!sealed.subarray(0, 5).equals(FILE_MAGIC)) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Unreadable encrypted file.")
  }
  const iv = sealed.subarray(5, 17)
  const tag = sealed.subarray(17, 33)
  const decipher = createDecipheriv("aes-256-gcm", fileKey(), iv)
  decipher.setAAD(Buffer.from(storageKey, "utf8"))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(sealed.subarray(33)), decipher.final()])
}
