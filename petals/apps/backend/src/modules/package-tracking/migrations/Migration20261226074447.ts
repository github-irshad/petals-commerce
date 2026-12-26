import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226074447 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "package_packing" drop constraint if exists "package_packing_order_id_unique";`);
    this.addSql(`create table if not exists "package_packing" ("id" text not null, "order_id" text not null, "seller_id" text not null, "method" text check ("method" in ('platform', 'self_ship')) not null, "weight_g" integer not null, "length_cm" integer not null, "width_cm" integer not null, "height_cm" integer not null, "chargeable_g" integer not null, "packed_at" timestamptz not null, "packed_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "package_packing_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_packing_deleted_at" ON "package_packing" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_package_packing_order_id_unique" ON "package_packing" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_packing_seller_id" ON "package_packing" ("seller_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "package_packing" cascade;`);
  }

}
