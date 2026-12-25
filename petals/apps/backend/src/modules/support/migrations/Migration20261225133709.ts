import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225133709 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "support_ticket" add column if not exists "seller_id" text null, add column if not exists "seller_asked_at" timestamptz null, add column if not exists "seller_answer" text null, add column if not exists "seller_answered_at" timestamptz null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_seller_id" ON "support_ticket" ("seller_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_support_ticket_seller_id";`);
    this.addSql(`alter table if exists "support_ticket" drop column if exists "seller_id", drop column if exists "seller_asked_at", drop column if exists "seller_answer", drop column if exists "seller_answered_at";`);
  }

}
