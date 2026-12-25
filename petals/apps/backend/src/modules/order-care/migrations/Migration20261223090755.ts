import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261223090755 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "package_return" ("id" text not null, "order_id" text not null, "order_group_id" text not null, "customer_id" text null, "seller_id" text null, "medusa_return_id" text null, "status" text check ("status" in ('requested', 'approved', 'team_review', 'rejected', 'pickup_scheduled', 'picked_up', 'received', 'accepted', 'claim_raised', 'refunded', 'cancelled', 'closed')) not null, "pickup_address" jsonb null, "refund_method" text check ("refund_method" in ('original', 'upi')) not null, "upi_encrypted" text null, "upi_last4" text null, "risk_level" text check ("risk_level" in ('low', 'medium', 'high')) not null, "risk_reasons" jsonb null, "decision_note" text null, "history" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "package_return_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_deleted_at" ON "package_return" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_order_id" ON "package_return" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_customer_id_created_at" ON "package_return" ("customer_id", "created_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_status_created_at" ON "package_return" ("status", "created_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_risk_level" ON "package_return" ("risk_level") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "package_return_item" ("id" text not null, "line_item_id" text not null, "quantity" integer not null, "reason" text not null, "note" text null, "amount" numeric not null, "return_request_id" text not null, "raw_amount" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "package_return_item_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_item_return_request_id" ON "package_return_item" ("return_request_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_item_deleted_at" ON "package_return_item" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_item_line_item_id" ON "package_return_item" ("line_item_id") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "package_return_photo" ("id" text not null, "customer_id" text null, "return_item_id" text null, "return_request_id" text null, "file_key" text not null, "mime_type" text not null, "size_bytes" integer not null, "sha256" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "package_return_photo_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_photo_deleted_at" ON "package_return_photo" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_photo_customer_id_created_at" ON "package_return_photo" ("customer_id", "created_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_photo_return_request_id" ON "package_return_photo" ("return_request_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_return_photo_return_item_id" ON "package_return_photo" ("return_item_id") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "package_return_item" add constraint "package_return_item_return_request_id_foreign" foreign key ("return_request_id") references "package_return" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "package_return_item" drop constraint if exists "package_return_item_return_request_id_foreign";`);

    this.addSql(`drop table if exists "package_return" cascade;`);

    this.addSql(`drop table if exists "package_return_item" cascade;`);

    this.addSql(`drop table if exists "package_return_photo" cascade;`);
  }

}
