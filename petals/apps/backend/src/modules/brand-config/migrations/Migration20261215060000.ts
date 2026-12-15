import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Editable homepage content (#94). Additive. */
export class Migration20261215060000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" add column if not exists "homepage" jsonb null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" drop column if exists "homepage";`)
  }
}
