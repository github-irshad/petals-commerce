import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226103116 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "seller_change" drop constraint if exists "seller_change_seller_id_kind_unique";`);
    this.addSql(`create table if not exists "seller_change" ("id" text not null, "seller_id" text not null, "kind" text check ("kind" in ('bank', 'business', 'close')) not null, "status" text check ("status" in ('pending', 'approved', 'rejected', 'cancelled')) not null default 'pending', "details" jsonb not null, "requested_by" text not null, "decided_by" text null, "decided_at" timestamptz null, "decision_note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_change_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_change_deleted_at" ON "seller_change" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seller_change_seller_id_kind_unique" ON "seller_change" ("seller_id", "kind") WHERE deleted_at IS NULL AND status = 'pending';`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_change_seller_id_created_at" ON "seller_change" ("seller_id", "created_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_change_status_created_at" ON "seller_change" ("status", "created_at") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "seller" drop constraint if exists "seller_status_check";`);

    this.addSql(`alter table if exists "seller" add column if not exists "payouts_held_until" timestamptz null;`);
    this.addSql(`alter table if exists "seller" add constraint "seller_status_check" check("status" in ('draft', 'submitted', 'in_review', 'needs_changes', 'approved', 'restricted', 'paused', 'suspended', 'closed'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "seller_change" cascade;`);

    this.addSql(`alter table if exists "seller" drop constraint if exists "seller_status_check";`);

    this.addSql(`alter table if exists "seller" drop column if exists "payouts_held_until";`);

    this.addSql(`alter table if exists "seller" add constraint "seller_status_check" check("status" in ('draft', 'submitted', 'in_review', 'needs_changes', 'approved', 'restricted', 'paused', 'suspended'));`);
  }

}
