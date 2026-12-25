import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../modules/order-care"
import type OrderCareModuleService from "../modules/order-care/service"
import { getPrivateStorage, type PrivateStorage } from "../lib/private-storage"
import { deletePhotos } from "../lib/order-care/privacy"

/**
 * Hourly (#45): return photos uploaded but never sent with a return, older
 * than a day, are deleted: the file first, then its row. A file that can't
 * be deleted keeps its row for the next run.
 */
export async function cleanReturnPhotos(container: MedusaContainer, { now = new Date(), storage = getPrivateStorage() }: { now?: Date; storage?: PrivateStorage } = {}) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const old = await care.listReturnPhotos({ return_item_id: null, created_at: { $lt: new Date(now.getTime() - 86_400_000) } } as never, { select: ["id", "file_key"], take: 500 })
  const failed = await deletePhotos(care, old, storage)
  return { deleted: old.length - failed, failed }
}

export default async function cleanReturnPhotosJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const { failed } = await cleanReturnPhotos(container)
    if (failed) logger.error(`Return photo cleanup: ${failed} file(s) couldn't be deleted; kept for the next run.`)
  } catch (e) {
    logger.error(`Return photo cleanup failed: ${(e as Error).message}`)
  }
}

export const config = { name: "clean-return-photos", schedule: "17 * * * *" }
