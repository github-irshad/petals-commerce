import { Migration } from "@medusajs/framework/mikro-orm/migrations";

// #89: cash on delivery fee and limit per brand. (`homepage` already exists from #94; the snapshot had missed it.)
export class Migration20261222161051 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" add column if not exists "cod_rules" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" drop column if exists "cod_rules";`);
  }

}
