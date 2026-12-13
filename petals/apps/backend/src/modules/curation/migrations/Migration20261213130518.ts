import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213130518 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "product_curation" ("id" text not null, "is_mikes_pick" boolean not null default false, "why_picked" text null, "size_fit_note" text null, "size_guide" jsonb null, "pairs_with_product_ids" jsonb null, "returnable" boolean not null default true, "ships_in_days" integer not null default 3, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_curation_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_curation_deleted_at" ON "product_curation" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_curation_is_mikes_pick" ON "product_curation" ("is_mikes_pick") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "product_curation" cascade;`);
  }

}
