import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261231192612 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "seller_contact_change" ("id" text not null, "seller_id" text not null, "before" jsonb not null, "after" jsonb not null, "changed_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_contact_change_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_contact_change_deleted_at" ON "seller_contact_change" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_contact_change_seller_id_created_at" ON "seller_contact_change" ("seller_id", "created_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "seller_contact_change" cascade;`);
  }

}
