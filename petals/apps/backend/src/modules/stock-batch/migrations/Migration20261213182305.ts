import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213182305 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "batch" drop constraint if exists "batch_variant_id_batch_number_unique";`);
    this.addSql(`create table if not exists "batch" ("id" text not null, "variant_id" text not null, "product_id" text not null, "seller_id" text not null, "batch_number" text not null, "made_on" text not null, "best_before" text not null, "expires_at" timestamptz not null, "quantity" integer not null, "status" text check ("status" in ('live', 'off_sale', 'expired', 'recalled')) not null default 'live', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "batch_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_batch_deleted_at" ON "batch" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_batch_variant_id_batch_number_unique" ON "batch" ("variant_id", "batch_number") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_batch_expires_at_status" ON "batch" ("expires_at", "status") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_batch_seller_id" ON "batch" ("seller_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "batch" cascade;`);
  }

}
