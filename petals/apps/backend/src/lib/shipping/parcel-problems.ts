import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { PACKAGE_TRACKING_MODULE } from "../../modules/package-tracking"
import type PackageTrackingModuleService from "../../modules/package-tracking/service"
import { ATTENTION_REASONS, type AttentionReason } from "./status"

/** GET /admin/v1/parcel-problems */
export const ListParcelProblems = z
  .object({ limit: z.coerce.number().int().min(1).max(50).default(20), offset: z.coerce.number().int().min(0).default(0) })
  .strict()

/** Parcels whose latest courier message needs a person (EC-309), longest waiting first. */
export async function parcelProblems(container: MedusaContainer, { limit, offset }: z.infer<typeof ListParcelProblems>) {
  const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const [rows, count] = await svc.listAndCountPackageShipments(
    { attention: Object.keys(ATTENTION_REASONS) },
    { select: ["id", "order_id", "courier_name", "awb", "package_status", "attention", "last_event_at"], order: { last_event_at: "ASC", id: "ASC" }, take: limit, skip: offset }
  )
  const problems = rows.map((r) => ({
    order_id: r.order_id,
    courier_name: r.courier_name,
    awb: r.awb,
    status: r.package_status,
    attention: r.attention,
    attention_label: ATTENTION_REASONS[r.attention as AttentionReason],
    since: r.last_event_at,
  }))
  return { problems, count, limit, offset }
}
