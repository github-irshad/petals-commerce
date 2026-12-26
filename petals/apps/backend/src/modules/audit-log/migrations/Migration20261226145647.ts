import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226145647 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "audit_price" add column if not exists "seen_at" timestamptz not null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "audit_price" drop column if exists "seen_at";`);
  }

}
