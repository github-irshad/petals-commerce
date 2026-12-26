import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226090155 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" add column if not exists "fee_lines" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" drop column if exists "fee_lines";`);
  }

}
