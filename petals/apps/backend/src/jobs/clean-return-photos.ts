import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../modules/order-care"
import type OrderCareModuleService from "../modules/order-care/service"
import { getPrivateStorage } from "../lib/private-storage"

/** Hourly (#45): return photos uploaded but never sent with a return, older than a day, are deleted (file and row). */
export default async function cleanReturnPhotosJob(container: MedusaContainer) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const old = await care.listReturnPhotos({ return_item_id: null, created_at: { $lt: new Date(Date.now() - 86_400_000) } } as never, { select: ["id", "file_key"], take: 500 })
    const storage = getPrivateStorage()
    for (const p of old) await storage.delete(p.file_key).catch(() => undefined)
    if (old.length) await care.deleteReturnPhotos(old.map((p) => p.id))
  } catch (e) {
    logger.error(`Return photo cleanup failed: ${(e as Error).message}`)
  }
}

export const config = { name: "clean-return-photos", schedule: "17 * * * *" }
