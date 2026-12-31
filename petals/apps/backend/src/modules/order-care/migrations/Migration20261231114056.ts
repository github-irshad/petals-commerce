import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261231114056 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "package_refund" add column if not exists "provider_refund_id" text null, add column if not exists "provider_checked_at" timestamptz null, add column if not exists "rounds" integer not null default 0;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_refund_provider_refund_id" ON "package_refund" ("provider_refund_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_package_refund_provider_refund_id";`);
    this.addSql(`alter table if exists "package_refund" drop column if exists "provider_refund_id", drop column if exists "provider_checked_at", drop column if exists "rounds";`);
  }

}
