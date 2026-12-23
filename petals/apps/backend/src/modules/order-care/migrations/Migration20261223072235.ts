import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261223072235 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "package_refund" drop constraint if exists "package_refund_kind_source_id_unique";`);
    this.addSql(`alter table if exists "package_cancellation" drop constraint if exists "package_cancellation_order_id_unique";`);
    this.addSql(`create table if not exists "package_cancellation" ("id" text not null, "order_id" text not null, "order_group_id" text not null, "customer_id" text null, "seller_id" text null, "status" text check ("status" in ('requested', 'cancelled', 'rejected')) not null, "stage" text check ("stage" in ('placed', 'packed')) not null, "reason" text not null, "note" text null, "requested_by" text check ("requested_by" in ('shopper', 'admin')) not null, "actor_id" text null, "decided_by" text null, "decided_at" timestamptz null, "decision_note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "package_cancellation_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_cancellation_deleted_at" ON "package_cancellation" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_package_cancellation_order_id_unique" ON "package_cancellation" ("order_id") WHERE status != 'rejected' AND deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_cancellation_order_group_id" ON "package_cancellation" ("order_group_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_cancellation_customer_id" ON "package_cancellation" ("customer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_cancellation_status_created_at" ON "package_cancellation" ("status", "created_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "package_refund" ("id" text not null, "order_id" text not null, "order_group_id" text not null, "customer_id" text null, "kind" text check ("kind" in ('cancellation', 'return')) not null, "source_id" text not null, "method" text check ("method" in ('original', 'upi')) not null, "amount" numeric not null, "currency_code" text not null, "payment_id" text null, "status" text check ("status" in ('pending', 'processing', 'refunded', 'failed', 'pending_payout')) not null default 'pending', "medusa_refund_id" text null, "upi_encrypted" text null, "upi_last4" text null, "payout_reference" text null, "attempts" integer not null default 0, "error" text null, "refunded_at" timestamptz null, "raw_amount" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "package_refund_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_refund_deleted_at" ON "package_refund" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_package_refund_kind_source_id_unique" ON "package_refund" ("kind", "source_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_refund_order_id" ON "package_refund" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_refund_status_updated_at" ON "package_refund" ("status", "updated_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "package_cancellation" cascade;`);

    this.addSql(`drop table if exists "package_refund" cascade;`);
  }

}
