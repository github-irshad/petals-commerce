import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Key test results shown in the product page lab block (#151). Additive. */
export class Migration20261214060000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "product_lab_report" add column if not exists "results" jsonb null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "product_lab_report" drop column if exists "results";`)
  }
}
