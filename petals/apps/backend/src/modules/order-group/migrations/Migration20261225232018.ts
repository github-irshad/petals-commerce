import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225232018 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" add column if not exists "accept_by" timestamptz null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_order_terms_accept_by" ON "order_terms" ("accept_by") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_order_terms_accept_by";`);
    this.addSql(`alter table if exists "order_terms" drop column if exists "accept_by";`);
  }

}
