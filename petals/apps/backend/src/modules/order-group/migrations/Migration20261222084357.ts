import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261222084357 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" drop constraint if exists "order_terms_order_id_unique";`);
    this.addSql(`create table if not exists "order_terms" ("id" text not null, "order_id" text not null, "order_group_id" text not null, "seller_id" text null, "fee_rule" text not null, "commission_percent" integer not null, "fixed_fee" numeric not null, "fee_gst_percent" integer not null, "delivery_zone" text null, "weight_slab_g" integer null, "delivery_charge" numeric not null, "return_window_days" integer not null, "cod" boolean not null default false, "shopper_terms_version" text null, "returns_policy_version" text null, "privacy_version" text null, "seller_agreement_version" text null, "placed_at" timestamptz not null, "raw_fixed_fee" jsonb not null, "raw_delivery_charge" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "order_terms_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_order_terms_deleted_at" ON "order_terms" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_order_terms_order_id_unique" ON "order_terms" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_order_terms_order_group_id" ON "order_terms" ("order_group_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_order_terms_seller_id" ON "order_terms" ("seller_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "order_terms" cascade;`);
  }

}
