import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213132528 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "product_lab_report" ("id" text not null, "lab_name" text not null, "nabl_certificate_no" text not null, "report_date" text not null, "batch_no" text not null, "file_key" text not null, "file_size" integer not null, "file_sha256" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_lab_report_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_lab_report_deleted_at" ON "product_lab_report" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "product_lab_report" cascade;`);
  }

}
