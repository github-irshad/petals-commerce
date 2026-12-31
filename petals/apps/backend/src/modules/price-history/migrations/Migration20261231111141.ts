import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261231111141 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "price_period" drop constraint if exists "price_period_variant_id_unique";`);
    this.addSql(`create table if not exists "price_period" ("id" text not null, "variant_id" text not null, "amount" numeric not null, "on_sale" boolean not null default false, "prior_amount" numeric null, "from_at" timestamptz not null, "to_at" timestamptz null, "raw_amount" jsonb not null, "raw_prior_amount" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "price_period_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_price_period_deleted_at" ON "price_period" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_price_period_variant_id_unique" ON "price_period" ("variant_id") WHERE to_at IS NULL AND deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_price_period_variant_id_from_at" ON "price_period" ("variant_id", "from_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "price_period" cascade;`);
  }

}
