import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227120318 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "fee_document" drop constraint if exists "fee_document_number_unique";`);
    this.addSql(`alter table if exists "fee_document" drop constraint if exists "fee_document_idempotency_key_unique";`);
    this.addSql(`create table if not exists "fee_document" ("id" text not null, "seller_id" text not null, "type" text check ("type" in ('invoice', 'credit_note')) not null, "month" text not null, "invoice_id" text null, "number" text not null, "financial_year" text not null, "sequence" integer not null, "date" text not null, "taxable_value" numeric not null, "tax_total" numeric not null, "total" numeric not null, "content" jsonb not null, "buyer_gstin_encrypted" text null, "created_by" text null, "idempotency_key" text not null, "raw_taxable_value" jsonb not null, "raw_tax_total" jsonb not null, "raw_total" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "fee_document_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_fee_document_deleted_at" ON "fee_document" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_fee_document_idempotency_key_unique" ON "fee_document" ("idempotency_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_fee_document_number_unique" ON "fee_document" ("number") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_fee_document_seller_id_month" ON "fee_document" ("seller_id", "month") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_fee_document_invoice_id" ON "fee_document" ("invoice_id") WHERE deleted_at IS NULL;`);
    // Issued fee invoices and credit notes are frozen (#123): any change or delete is refused. Written by hand (not generated).
    this.addSql(`create or replace function sbm_frozen_fee_document() returns trigger language plpgsql as $$
begin
  raise exception 'Issued fee invoices are frozen; issue a credit note instead.';
end $$;`);
    this.addSql(`drop trigger if exists "fee_document_frozen" on "fee_document";`);
    this.addSql(`create trigger "fee_document_frozen" before update or delete on "fee_document" for each row execute function sbm_frozen_fee_document();`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "fee_document" cascade;`);
    this.addSql(`drop function if exists sbm_frozen_fee_document();`);
  }

}
