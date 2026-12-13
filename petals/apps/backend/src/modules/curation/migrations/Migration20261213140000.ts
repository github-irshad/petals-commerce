import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Board #32: the shop listing filters products by category. Medusa's
 * product_category_product link table is only indexed on (product_id,
 * product_category_id), so a category lookup scans it. Additive and
 * idempotent; safe to keep after a rollback.
 */
export class Migration20261213140000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      'create index if not exists "IDX_sbm_product_category_product_category_id" on "product_category_product" ("product_category_id");'
    )
  }

  override async down(): Promise<void> {
    this.addSql('drop index if exists "IDX_sbm_product_category_product_category_id";')
  }
}
