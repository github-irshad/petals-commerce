import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261231111812 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" add column if not exists "legal_name" text null, add column if not exists "head_office_address" text null, add column if not exists "branch_addresses" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" drop column if exists "legal_name", drop column if exists "head_office_address", drop column if exists "branch_addresses";`);
  }

}
