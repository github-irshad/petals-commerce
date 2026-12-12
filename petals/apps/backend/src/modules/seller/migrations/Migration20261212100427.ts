import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261212100427 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "seller_address" ("id" text not null, "type" text check ("type" in ('pickup', 'registered')) not null, "contact_name" text not null, "phone" text not null, "address_1" text not null, "address_2" text null, "landmark" text null, "city" text not null, "state" text not null, "pincode" text not null, "is_default" boolean not null default false, "seller_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_address_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_address_seller_id" ON "seller_address" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_address_deleted_at" ON "seller_address" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "seller_bank_account" ("id" text not null, "account_holder" text not null, "account_number_encrypted" text not null, "account_number_hash" text not null, "account_last4" text not null, "ifsc" text not null, "is_active" boolean not null default true, "seller_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_bank_account_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_bank_account_seller_id" ON "seller_bank_account" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_bank_account_deleted_at" ON "seller_bank_account" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "seller_address" add constraint "seller_address_seller_id_foreign" foreign key ("seller_id") references "seller" ("id") on update cascade;`);

    this.addSql(`alter table if exists "seller_bank_account" add constraint "seller_bank_account_seller_id_foreign" foreign key ("seller_id") references "seller" ("id") on update cascade;`);

    this.addSql(`alter table if exists "seller" add column if not exists "business_type" text check ("business_type" in ('individual', 'proprietorship', 'partnership', 'llp', 'private_limited', 'public_limited')) null, add column if not exists "gstin_encrypted" text null, add column if not exists "gstin_hash" text null, add column if not exists "gstin_last4" text null, add column if not exists "pan_encrypted" text null, add column if not exists "pan_hash" text null, add column if not exists "pan_last4" text null, add column if not exists "onboarding_step" integer not null default 0, add column if not exists "submitted_at" timestamptz null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_gstin_hash" ON "seller" ("gstin_hash") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_pan_hash" ON "seller" ("pan_hash") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "seller_address" cascade;`);

    this.addSql(`drop table if exists "seller_bank_account" cascade;`);

    this.addSql(`drop index if exists "IDX_seller_gstin_hash";`);
    this.addSql(`drop index if exists "IDX_seller_pan_hash";`);
    this.addSql(`alter table if exists "seller" drop column if exists "business_type", drop column if exists "gstin_encrypted", drop column if exists "gstin_hash", drop column if exists "gstin_last4", drop column if exists "pan_encrypted", drop column if exists "pan_hash", drop column if exists "pan_last4", drop column if exists "onboarding_step", drop column if exists "submitted_at";`);
  }

}
