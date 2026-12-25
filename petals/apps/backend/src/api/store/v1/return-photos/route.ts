import { createHash } from "node:crypto"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../../../modules/order-care"
import type OrderCareModuleService from "../../../../modules/order-care/service"
import { toTicketPhoto } from "../../../../lib/support-photos"
import { encryptFile } from "../../../../lib/sensitive-data"
import { getPrivateStorage } from "../../../../lib/private-storage"
import { returnPhotoKey } from "../../../../workflows/create-package-return"

/** Unattached photos a shopper can have waiting (a day's worth). */
const MAX_PENDING = 30

/**
 * POST /store/v1/return-photos (#183): one photo for a return, multipart
 * field "file". Checked by its bytes, re-encoded to WebP (metadata such as
 * GPS dropped), stored encrypted in private storage. Returns its id, to be
 * listed on a return item. Only its owner and admins can read it.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const customerId = req.auth_context.actor_id
  const file = (req as unknown as { file?: { buffer: Buffer } }).file
  if (!file?.buffer?.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Add a photo in the 'file' field.")
  const care = req.scope.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const pending = await care.listReturnPhotos({ customer_id: customerId, return_item_id: null, created_at: { $gte: new Date(Date.now() - 86_400_000) } } as never, { select: ["id"], take: MAX_PENDING + 1 })
  if (pending.length >= MAX_PENDING) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Too many photos waiting. Send your return, or try again tomorrow.")
  const photo = await toTicketPhoto(file.buffer)
  const key = returnPhotoKey(customerId)
  await getPrivateStorage().put(key, encryptFile(photo, key), "application/octet-stream")
  const row = await care.createReturnPhotos({ customer_id: customerId, file_key: key, mime_type: "image/webp", size_bytes: photo.length, sha256: createHash("sha256").update(photo).digest("hex") })
  res.json({ photo: { id: row.id } })
}
