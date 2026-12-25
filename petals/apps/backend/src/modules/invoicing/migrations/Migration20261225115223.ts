import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225115223 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "invoice_series" drop constraint if exists "invoice_series_seller_id_financial_year_doc_type_unique";`);
    this.addSql(`alter table if exists "invoice_prefix" drop constraint if exists "invoice_prefix_prefix_unique";`);
    this.addSql(`alter table if exists "invoice_prefix" drop constraint if exists "invoice_prefix_seller_id_unique";`);
    this.addSql(`alter table if exists "invoice" drop constraint if exists "invoice_seller_id_number_unique";`);
    this.addSql(`alter table if exists "invoice" drop constraint if exists "invoice_order_id_unique";`);
    this.addSql(`alter table if exists "credit_note" drop constraint if exists "credit_note_source_id_unique";`);
    this.addSql(`alter table if exists "credit_note" drop constraint if exists "credit_note_seller_id_number_unique";`);
    this.addSql(`create table if not exists "credit_note" ("id" text not null, "invoice_id" text not null, "seller_id" text not null, "order_id" text not null, "number" text not null, "financial_year" text not null, "sequence" integer not null, "note_date" text not null, "issued_at" timestamptz not null, "reason" text not null, "source_id" text null, "taxable_value" numeric not null, "tax_total" numeric not null, "total" numeric not null, "content" jsonb not null, "file_key" text null, "raw_taxable_value" jsonb not null, "raw_tax_total" jsonb not null, "raw_total" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "credit_note_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_credit_note_deleted_at" ON "credit_note" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_credit_note_invoice_id" ON "credit_note" ("invoice_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_credit_note_seller_id_number_unique" ON "credit_note" ("seller_id", "number") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_credit_note_source_id_unique" ON "credit_note" ("source_id") WHERE deleted_at IS NULL AND source_id IS NOT NULL;`);

    this.addSql(`create table if not exists "invoice" ("id" text not null, "seller_id" text not null, "order_id" text not null, "order_group_id" text null, "number" text not null, "financial_year" text not null, "sequence" integer not null, "invoice_date" text not null, "issued_at" timestamptz not null, "place_of_supply" text not null, "currency_code" text not null, "taxable_value" numeric not null, "tax_total" numeric not null, "total" numeric not null, "content" jsonb not null, "file_key" text null, "raw_taxable_value" jsonb not null, "raw_tax_total" jsonb not null, "raw_total" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "invoice_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_invoice_deleted_at" ON "invoice" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_invoice_order_id_unique" ON "invoice" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_invoice_seller_id_number_unique" ON "invoice" ("seller_id", "number") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "invoice_prefix" ("id" text not null, "seller_id" text not null, "prefix" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "invoice_prefix_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_invoice_prefix_deleted_at" ON "invoice_prefix" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_invoice_prefix_seller_id_unique" ON "invoice_prefix" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_invoice_prefix_prefix_unique" ON "invoice_prefix" ("prefix") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "invoice_series" ("id" text not null, "seller_id" text not null, "financial_year" text not null, "doc_type" text check ("doc_type" in ('invoice', 'credit_note')) not null, "prefix" text not null, "last_number" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "invoice_series_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_invoice_series_deleted_at" ON "invoice_series" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_invoice_series_seller_id_financial_year_doc_type_unique" ON "invoice_series" ("seller_id", "financial_year", "doc_type") WHERE deleted_at IS NULL;`);
    // Issued GST documents are frozen (#90): any change but saving the PDF key once, or any delete, is refused.
    // Corrections are credit notes. Written by hand (not generated).
    this.addSql(`create or replace function sbm_frozen_document() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Issued GST documents are frozen and are never deleted.';
  end if;
  if (to_jsonb(new) - 'file_key' - 'updated_at') is distinct from (to_jsonb(old) - 'file_key' - 'updated_at')
     or (old.file_key is not null and new.file_key is distinct from old.file_key) then
    raise exception 'Issued GST documents are frozen; issue a credit note instead.';
  end if;
  return new;
end $$;`);
    this.addSql(`drop trigger if exists "invoice_frozen" on "invoice";`);
    this.addSql(`create trigger "invoice_frozen" before update or delete on "invoice" for each row execute function sbm_frozen_document();`);
    this.addSql(`drop trigger if exists "credit_note_frozen" on "credit_note";`);
    this.addSql(`create trigger "credit_note_frozen" before update or delete on "credit_note" for each row execute function sbm_frozen_document();`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop trigger if exists "credit_note_frozen" on "credit_note";`);
    this.addSql(`drop trigger if exists "invoice_frozen" on "invoice";`);
    this.addSql(`drop function if exists sbm_frozen_document();`);

    this.addSql(`drop table if exists "credit_note" cascade;`);

    this.addSql(`drop table if exists "invoice" cascade;`);

    this.addSql(`drop table if exists "invoice_prefix" cascade;`);

    this.addSql(`drop table if exists "invoice_series" cascade;`);
  }

}
