import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226095311 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "package_return" add column if not exists "reply_by" timestamptz null, add column if not exists "seller_decision" text check ("seller_decision" in ('approved', 'rejected')) null, add column if not exists "seller_note" text null, add column if not exists "seller_decided_at" timestamptz null, add column if not exists "appeal_note" text null, add column if not exists "appealed_at" timestamptz null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_seller_id_status_created_at" ON "package_return" ("seller_id", "status", "created_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_package_return_seller_id_status_created_at";`);
    this.addSql(`alter table if exists "package_return" drop column if exists "reply_by", drop column if exists "seller_decision", drop column if exists "seller_note", drop column if exists "seller_decided_at", drop column if exists "appeal_note", drop column if exists "appealed_at";`);
  }

}
