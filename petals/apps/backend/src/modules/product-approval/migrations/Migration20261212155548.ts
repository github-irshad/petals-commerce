import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261212155548 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "listing" ("id" text not null, "status" text check ("status" in ('draft', 'pending', 'live', 'sent_back', 'inactive')) not null default 'draft', "submitted_at" timestamptz null, "reviewed_at" timestamptz null, "reviewed_by" text null, "sent_back_reason" text null, "approved_price_snapshot" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "listing_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_listing_deleted_at" ON "listing" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_listing_status" ON "listing" ("status") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "listing_review" ("id" text not null, "decision" text check ("decision" in ('submitted', 'approved', 'sent_back', 'deactivated', 'price_change')) not null, "reason" text null, "actor" text not null, "actor_type" text check ("actor_type" in ('admin', 'seller', 'system')) not null, "at" timestamptz not null, "listing_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "listing_review_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_listing_review_listing_id" ON "listing_review" ("listing_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_listing_review_deleted_at" ON "listing_review" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_listing_review_listing_id_at" ON "listing_review" ("listing_id", "at") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "listing_review" add constraint "listing_review_listing_id_foreign" foreign key ("listing_id") references "listing" ("id") on update cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "listing_review" drop constraint if exists "listing_review_listing_id_foreign";`);

    this.addSql(`drop table if exists "listing" cascade;`);

    this.addSql(`drop table if exists "listing_review" cascade;`);
  }

}
