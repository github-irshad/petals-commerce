import { model } from "@medusajs/framework/utils"

/**
 * A photo for a return (#45): uploaded first (owner = customer), attached to
 * one return item when the return is sent. Re-encoded to WebP and stored
 * encrypted in private storage; only its owner and admins can see it.
 * Unattached photos older than a day are deleted by the cleanup job.
 */
const ReturnPhoto = model
  .define("package_return_photo", {
    id: model.id({ prefix: "rpho" }).primaryKey(),
    customer_id: model.text().nullable(),
    return_item_id: model.text().nullable(),
    return_request_id: model.text().nullable(),
    file_key: model.text(),
    mime_type: model.text(),
    size_bytes: model.number(),
    sha256: model.text(),
  })
  .indexes([{ on: ["customer_id", "created_at"] }, { on: ["return_request_id"] }, { on: ["return_item_id"] }])

export default ReturnPhoto
