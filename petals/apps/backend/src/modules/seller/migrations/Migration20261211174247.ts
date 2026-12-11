import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261211174247 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "seller_user" drop constraint if exists "seller_user_email_unique";`);
    this.addSql(`alter table if exists "seller" drop constraint if exists "seller_handle_unique";`);
    this.addSql(`create table if not exists "seller" ("id" text not null, "handle" text not null, "display_name" text not null, "legal_name" text null, "city" text null, "state" text null, "status" text check ("status" in ('draft', 'submitted', 'in_review', 'needs_changes', 'approved', 'restricted', 'paused', 'suspended')) not null default 'draft', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seller_handle_unique" ON "seller" ("handle") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_deleted_at" ON "seller" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_status" ON "seller" ("status") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "seller_user" ("id" text not null, "email" text not null, "name" text null, "phone" text null, "role" text check ("role" in ('owner', 'staff')) not null default 'owner', "status" text check ("status" in ('invited', 'active', 'disabled')) not null default 'invited', "seller_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_user_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seller_user_email_unique" ON "seller_user" ("email") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_user_seller_id" ON "seller_user" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_user_deleted_at" ON "seller_user" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "seller_user" add constraint "seller_user_seller_id_foreign" foreign key ("seller_id") references "seller" ("id") on update cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "seller_user" drop constraint if exists "seller_user_seller_id_foreign";`);

    this.addSql(`drop table if exists "seller" cascade;`);

    this.addSql(`drop table if exists "seller_user" cascade;`);
  }

}
