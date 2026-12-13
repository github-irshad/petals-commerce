import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213190227 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" add column if not exists "announcement" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" drop column if exists "announcement";`);
  }

}
