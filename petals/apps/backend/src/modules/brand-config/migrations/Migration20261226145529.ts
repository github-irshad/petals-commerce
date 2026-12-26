import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226145529 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" add column if not exists "max_shopper_sessions" integer not null default 5;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" drop column if exists "max_shopper_sessions";`);
  }

}
