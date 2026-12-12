import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261212145834 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "seller_check" ("id" text not null, "type" text check ("type" in ('email', 'gstin', 'pan', 'bank_account', 'document', 'identity_call', 'decision')) not null, "subject_id" text null, "status" text check ("status" in ('verified', 'rejected', 'approved', 'changes_requested')) not null, "method" text check ("method" in ('manual', 'provider')) not null default 'manual', "provider_id" text null, "result" jsonb null, "notes" text null, "checked_by" text not null, "checked_at" timestamptz not null, "seller_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_check_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_check_seller_id" ON "seller_check" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_check_deleted_at" ON "seller_check" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_check_seller_id_type_subject_id" ON "seller_check" ("seller_id", "type", "subject_id") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "seller_check" add constraint "seller_check_seller_id_foreign" foreign key ("seller_id") references "seller" ("id") on update cascade;`);

    this.addSql(`alter table if exists "seller" add column if not exists "approved_at" timestamptz null, add column if not exists "approved_by" text null, add column if not exists "review_note" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "seller_check" cascade;`);

    this.addSql(`alter table if exists "seller" drop column if exists "approved_at", drop column if exists "approved_by", drop column if exists "review_note";`);
  }

}
