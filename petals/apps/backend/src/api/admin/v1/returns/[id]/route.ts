import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../../../../modules/order-care"
import type OrderCareModuleService from "../../../../../modules/order-care/service"
import { RETURN_LABEL, RETURN_REASONS, teamMoves, type ReturnStatus } from "../../../../../lib/order-care/returns"

/** GET /admin/v1/returns/:id (#45): one return with items, photos (ids), pickup address, risk, refund and history; the moves allowed now. UPI only as last 4. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const care = req.scope.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [r] = /^rreq_[A-Za-z0-9]{1,60}$/.test(req.params.id) ? await care.listReturnRequests({ id: req.params.id }, { relations: ["items"], take: 1 }) : []
  if (!r) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Return not found.")
  const [photos, refunds, { data: lines }] = await Promise.all([
    care.listReturnPhotos({ return_request_id: r.id }, { select: ["id", "return_item_id"] }),
    care.listPackageRefunds({ kind: "return", source_id: r.id }, { select: ["id", "method", "amount", "status", "error", "upi_last4", "payout_reference", "refunded_at", "breakdown"] }),
    req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order_line_item", fields: ["id", "title", "product_title", "variant_title"], filters: { id: (r.items ?? []).map((i) => i.line_item_id) } }),
  ])
  const titleOf = new Map((lines as { id: string; title: string; product_title?: string | null; variant_title?: string | null }[]).map((l) => [l.id, [l.product_title ?? l.title, l.variant_title].filter(Boolean).join(" · ")]))
  const { upi_encrypted: _secret, ...safe } = r as Record<string, unknown>
  res.json({
    return: {
      ...safe,
      label: RETURN_LABEL[r.status as ReturnStatus],
      moves: teamMoves(r as { status: ReturnStatus; appealed_at?: unknown }),
      items: (r.items ?? []).map((i) => ({ ...i, amount: Number(i.amount), title: titleOf.get(i.line_item_id) ?? "Item", reason_label: RETURN_REASONS[i.reason as keyof typeof RETURN_REASONS] ?? i.reason, photo_ids: photos.filter((p) => p.return_item_id === i.id).map((p) => p.id) })),
      refund: refunds[0] ?? null,
    },
  })
}
