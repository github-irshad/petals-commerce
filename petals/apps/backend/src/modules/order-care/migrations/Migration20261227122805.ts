import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227122805 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "refusal_charge" drop constraint if exists "refusal_charge_order_id_unique";`);
    this.addSql(`create table if not exists "refusal_charge" ("id" text not null, "order_id" text not null, "order_number" text not null, "seller_id" text not null, "customer_id" text null, "amount" numeric not null, "seller_share" numeric not null, "status" text check ("status" in ('not_charged', 'owed', 'paid', 'waived')) not null, "paid_order_group_id" text null, "paid_at" timestamptz null, "seller_credited" boolean not null default false, "waived_by" text null, "note" text null, "raw_amount" jsonb not null, "raw_seller_share" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "refusal_charge_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_refusal_charge_deleted_at" ON "refusal_charge" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_refusal_charge_order_id_unique" ON "refusal_charge" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_refusal_charge_customer_id_status" ON "refusal_charge" ("customer_id", "status") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_refusal_charge_status_created_at" ON "refusal_charge" ("status", "created_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_refusal_charge_paid_order_group_id" ON "refusal_charge" ("paid_order_group_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "refusal_charge" cascade;`);
  }

}
