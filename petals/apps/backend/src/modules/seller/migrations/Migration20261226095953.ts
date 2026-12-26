import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226095953 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "seller_device" drop constraint if exists "seller_device_seller_id_device_hash_unique";`);
    this.addSql(`create table if not exists "seller_device" ("id" text not null, "seller_id" text not null, "device_hash" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_device_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_device_deleted_at" ON "seller_device" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seller_device_seller_id_device_hash_unique" ON "seller_device" ("seller_id", "device_hash") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_device_device_hash" ON "seller_device" ("device_hash") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "seller" add column if not exists "id_clashes" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "seller_device" cascade;`);

    this.addSql(`alter table if exists "seller" drop column if exists "id_clashes";`);
  }

}
