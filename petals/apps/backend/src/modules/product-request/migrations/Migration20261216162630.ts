import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261216162630 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "product_request" ("id" text not null, "sales_channel_id" text not null, "query" text not null, "details" text null, "email" text null, "status" text check ("status" in ('new', 'reviewed', 'added', 'declined')) not null default 'new', "admin_note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_request_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_request_deleted_at" ON "product_request" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_request_status_created_at" ON "product_request" ("status", "created_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_request_sales_channel_id" ON "product_request" ("sales_channel_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "product_request" cascade;`);
  }

}
