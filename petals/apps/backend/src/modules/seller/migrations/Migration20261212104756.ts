import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261212104756 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "seller_document" ("id" text not null, "type" text check ("type" in ('gst_certificate', 'pan_card', 'cancelled_cheque', 'brand_authorisation', 'cosmetic_licence')) not null, "file_key" text not null, "mime_type" text not null, "size_bytes" integer not null, "sha256" text not null, "status" text check ("status" in ('uploaded', 'accepted', 'rejected', 'replaced')) not null default 'uploaded', "review_note" text null, "reviewed_by" text null, "reviewed_at" timestamptz null, "seller_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_document_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_document_seller_id" ON "seller_document" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_document_deleted_at" ON "seller_document" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_document_seller_id_type_status" ON "seller_document" ("seller_id", "type", "status") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "seller_document" add constraint "seller_document_seller_id_foreign" foreign key ("seller_id") references "seller" ("id") on update cascade;`);

    this.addSql(`alter table if exists "seller" add column if not exists "selling_categories" jsonb null, add column if not exists "sells_other_brands" boolean null, add column if not exists "grievance_contact" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "seller_document" cascade;`);

    this.addSql(`alter table if exists "seller" drop column if exists "selling_categories", drop column if exists "sells_other_brands", drop column if exists "grievance_contact";`);
  }

}
