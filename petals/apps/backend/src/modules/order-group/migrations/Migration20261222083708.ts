import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261222083708 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "payment_allocation" drop constraint if exists "payment_allocation_order_id_unique";`);
    this.addSql(`alter table if exists "order_group" drop constraint if exists "order_group_checkout_order_id_unique";`);
    this.addSql(`alter table if exists "order_group" drop constraint if exists "order_group_cart_id_unique";`);
    this.addSql(`create table if not exists "order_group" ("id" text not null, "display_id" serial, "customer_id" text null, "cart_id" text not null, "checkout_order_id" text not null, "currency_code" text not null, "total" numeric not null, "raw_total" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "order_group_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_order_group_deleted_at" ON "order_group" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_order_group_cart_id_unique" ON "order_group" ("cart_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_order_group_checkout_order_id_unique" ON "order_group" ("checkout_order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_order_group_customer_id" ON "order_group" ("customer_id") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "payment_allocation" ("id" text not null, "order_id" text not null, "seller_id" text null, "amount" numeric not null, "order_group_id" text not null, "raw_amount" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "payment_allocation_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payment_allocation_order_group_id" ON "payment_allocation" ("order_group_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payment_allocation_deleted_at" ON "payment_allocation" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_payment_allocation_order_id_unique" ON "payment_allocation" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payment_allocation_seller_id" ON "payment_allocation" ("seller_id") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "payment_allocation" add constraint "payment_allocation_order_group_id_foreign" foreign key ("order_group_id") references "order_group" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "payment_allocation" drop constraint if exists "payment_allocation_order_group_id_foreign";`);

    this.addSql(`drop table if exists "order_group" cascade;`);

    this.addSql(`drop table if exists "payment_allocation" cascade;`);
  }

}
