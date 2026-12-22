import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261222154202 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "orphan_payment_refund" drop constraint if exists "orphan_payment_refund_provider_provider_payment_id_unique";`);
    this.addSql(`create table if not exists "orphan_payment_refund" ("id" text not null, "provider" text not null, "provider_payment_id" text not null, "provider_order_id" text null, "payment_session_id" text null, "cart_id" text null, "amount" integer not null, "currency" text not null, "reason" text not null, "status" text check ("status" in ('pending', 'refunded', 'failed')) not null default 'pending', "provider_refund_id" text null, "error" text null, "attempts" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "orphan_payment_refund_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_orphan_payment_refund_deleted_at" ON "orphan_payment_refund" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_orphan_payment_refund_provider_provider_payment_id_unique" ON "orphan_payment_refund" ("provider", "provider_payment_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_orphan_payment_refund_status_created_at" ON "orphan_payment_refund" ("status", "created_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "orphan_payment_refund" cascade;`);
  }

}
