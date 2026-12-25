import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225200639 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" add column if not exists "dispatch_rules" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" drop column if exists "dispatch_rules";`);
  }

}
