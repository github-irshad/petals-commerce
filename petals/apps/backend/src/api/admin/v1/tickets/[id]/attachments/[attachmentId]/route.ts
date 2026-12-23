import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SUPPORT_MODULE } from "../../../../../../../modules/support"
import type SupportModuleService from "../../../../../../../modules/support/service"
import { getPrivateStorage } from "../../../../../../../lib/private-storage"
import { decryptFile } from "../../../../../../../lib/sensitive-data"

/**
 * GET /admin/v1/tickets/:id/attachments/:attachmentId (#185): one photo from
 * a ticket. Admin only; the photo must belong to the ticket in the URL;
 * always a download, never cached, sandboxed.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const support: SupportModuleService = req.scope.resolve(SUPPORT_MODULE)
  const [a] = await support.listTicketAttachments({ id: req.params.attachmentId, ticket_id: req.params.id } as never, { take: 1 })
  if (!a) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Photo not found.")
  const file = decryptFile(await getPrivateStorage().get(a.file_key), a.file_key)
  res.setHeader("Content-Type", a.mime_type)
  res.setHeader("Content-Disposition", `attachment; filename="ticket-photo-${a.id}.webp"`)
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox")
  res.status(200).send(file)
}
