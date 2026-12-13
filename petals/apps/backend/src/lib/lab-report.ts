import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { getAttributeSetForProduct } from "./attributes"

/** Lab report details (#85). Sent as multipart form fields with the PDF. */
export const LabReportFields = z
  .object({
    lab_name: z.string().trim().min(2).max(120),
    nabl_certificate_no: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9\-/ ]{2,29}$/, "Enter the lab's NABL certificate number, e.g. TC-5678."),
    report_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD.")
      .refine((d) => !Number.isNaN(Date.parse(d)) && Date.parse(d) <= Date.now(), "The report date can't be in the future."),
    batch_no: z.string().trim().min(1).max(40),
  })
  .strict()
export type LabReportFieldsType = z.infer<typeof LabReportFields>

export type LabReport = LabReportFieldsType & { id: string; file_key: string; file_size: number; file_sha256: string; updated_at?: Date | string }

/** The product's lab report, and whether its category needs one. */
export async function loadLabReportState(container: MedusaContainer, productId: string) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data }, set] = await Promise.all([
    query.graph({ entity: "product", fields: ["id", "product_lab_report.*"], filters: { id: productId } }),
    getAttributeSetForProduct(container, productId).catch(() => null),
  ])
  return {
    exists: !!data[0],
    required: !!set?.requires_lab_report,
    report: (data[0]?.product_lab_report ?? null) as LabReport | null,
  }
}

/** What a shopper or reviewer may see; the storage key stays server-side. */
export const publicLabReport = (r: LabReport | null) =>
  r ? { lab_name: r.lab_name, nabl_certificate_no: r.nabl_certificate_no, report_date: r.report_date, batch_no: r.batch_no, file_size: r.file_size } : null
