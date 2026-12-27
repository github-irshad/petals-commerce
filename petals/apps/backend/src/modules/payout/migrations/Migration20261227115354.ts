import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227115354 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "payout_settlement" drop constraint if exists "payout_settlement_order_id_unique";`);
    this.addSql(`alter table if exists "payout_ledger_entry" drop constraint if exists "payout_ledger_entry_idempotency_key_unique";`);
    this.addSql(`alter table if exists "payout" drop constraint if exists "payout_idempotency_key_unique";`);
    this.addSql(`create table if not exists "payout" ("id" text not null, "seller_id" text not null, "day" text not null, "amount" numeric not null, "orders" integer not null, "status" text check ("status" in ('scheduled', 'processing', 'paid', 'failed')) not null default 'scheduled', "provider" text not null, "bank_account_id" text not null, "bank_last4" text not null, "reference" text null, "note" text null, "paid_at" timestamptz null, "updated_by" text null, "idempotency_key" text not null, "raw_amount" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "payout_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payout_deleted_at" ON "payout" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_payout_idempotency_key_unique" ON "payout" ("idempotency_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payout_seller_id_created_at" ON "payout" ("seller_id", "created_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payout_status_created_at" ON "payout" ("status", "created_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "payout_ledger_entry" ("id" text not null, "seller_id" text not null, "order_id" text null, "type" text check ("type" in ('sale', 'delivery', 'commission', 'fixed_fee', 'gst_on_fees', 'tcs', 'refund', 'delivery_cost', 'return_courier', 'gateway', 'penalty', 'adjustment', 'payout')) not null, "amount" numeric not null, "payout_id" text null, "note" text null, "created_by" text null, "idempotency_key" text null, "raw_amount" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "payout_ledger_entry_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payout_ledger_entry_deleted_at" ON "payout_ledger_entry" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payout_ledger_entry_seller_id_payout_id" ON "payout_ledger_entry" ("seller_id", "payout_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payout_ledger_entry_order_id" ON "payout_ledger_entry" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payout_ledger_entry_payout_id" ON "payout_ledger_entry" ("payout_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_payout_ledger_entry_idempotency_key_unique" ON "payout_ledger_entry" ("idempotency_key") WHERE idempotency_key IS NOT NULL AND deleted_at IS NULL;`);

    this.addSql(`create table if not exists "payout_settlement" ("id" text not null, "order_id" text not null, "seller_id" text not null, "outcome" text check ("outcome" in ('delivered', 'undelivered', 'cancelled')) not null, "net" numeric not null, "settled_at" timestamptz not null, "checked_at" timestamptz not null, "raw_net" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "payout_settlement_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payout_settlement_deleted_at" ON "payout_settlement" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_payout_settlement_order_id_unique" ON "payout_settlement" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payout_settlement_seller_id" ON "payout_settlement" ("seller_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "payout" cascade;`);

    this.addSql(`drop table if exists "payout_ledger_entry" cascade;`);

    this.addSql(`drop table if exists "payout_settlement" cascade;`);
  }

}
