import { model } from "@medusajs/framework/utils"

/**
 * The lab test report for a skin care or hair care product (board #85):
 * the details shown on the product page and the PDF behind "View full
 * report". The PDF is stored encrypted in private storage and served only
 * through our routes. One per product, linked 1–1.
 */
const ProductLabReport = model.define("product_lab_report", {
  id: model.id({ prefix: "labr" }).primaryKey(),
  lab_name: model.text(),
  // NABL accreditation certificate number of the lab, e.g. "TC-5678"
  nabl_certificate_no: model.text(),
  // "YYYY-MM-DD"
  report_date: model.text(),
  batch_no: model.text(),
  // Key results from the report for the product page, e.g.
  // [{ test: "Microbial count", result: "Within limits" }] (#151)
  results: model.json().nullable(),
  file_key: model.text(),
  file_size: model.number(),
  file_sha256: model.text(),
})

export default ProductLabReport
