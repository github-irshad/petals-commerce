import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261211171455 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "brand_config" drop constraint if exists "brand_config_handle_unique";`);
    this.addSql(`create table if not exists "brand_config" ("id" text not null, "handle" text not null, "name" text not null, "domain" text null, "theme_key" text not null, "return_window_days" integer not null default 7, "return_rules" jsonb null, "shipping_rules" jsonb null, "cod_enabled" boolean not null default false, "support_email" text null, "support_phone" text null, "grievance_officer" jsonb null, "notification_templates" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "brand_config_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_brand_config_handle_unique" ON "brand_config" ("handle") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_brand_config_deleted_at" ON "brand_config" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "brand_config" cascade;`);
  }

}
