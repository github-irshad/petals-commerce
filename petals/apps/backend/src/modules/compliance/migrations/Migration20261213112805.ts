import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213112805 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "product_declaration" ("id" text not null, "generic_name" text null, "manufacturer" jsonb null, "packer" jsonb null, "importer" jsonb null, "country_of_origin" text null, "net_quantity" jsonb null, "mrp" jsonb null, "consumer_care" jsonb null, "manufactured_on" text null, "dimensions" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_declaration_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_declaration_deleted_at" ON "product_declaration" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "product_declaration" cascade;`);
  }

}
