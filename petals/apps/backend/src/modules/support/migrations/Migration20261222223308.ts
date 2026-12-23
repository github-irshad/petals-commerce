import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261222223308 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "support_ticket" ("id" text not null, "display_id" serial, "type" text check ("type" in ('grievance', 'problem')) not null, "status" text check ("status" in ('new', 'acknowledged', 'resolved')) not null default 'new', "sales_channel_id" text not null, "customer_id" text null, "contact_name" text null, "contact_email" text null, "contact_phone" text null, "reply_via" text check ("reply_via" in ('sms', 'whatsapp', 'email')) null, "topic" text null, "order_id" text null, "order_number" text null, "package_order_id" text null, "line_item_id" text null, "description" text not null, "acknowledge_by" timestamptz not null, "resolve_by" timestamptz not null, "ack_sent_at" timestamptz null, "acknowledged_at" timestamptz null, "resolved_at" timestamptz null, "resolution_note" text null, "admin_note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "support_ticket_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_deleted_at" ON "support_ticket" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_type_status_created_at" ON "support_ticket" ("type", "status", "created_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_customer_id_status" ON "support_ticket" ("customer_id", "status") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_contact_email" ON "support_ticket" ("contact_email") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_sales_channel_id" ON "support_ticket" ("sales_channel_id") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "support_ticket_attachment" ("id" text not null, "ticket_id" text not null, "file_key" text not null, "mime_type" text not null, "size_bytes" integer not null, "sha256" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "support_ticket_attachment_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_attachment_ticket_id" ON "support_ticket_attachment" ("ticket_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_attachment_deleted_at" ON "support_ticket_attachment" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "support_ticket_attachment" add constraint "support_ticket_attachment_ticket_id_foreign" foreign key ("ticket_id") references "support_ticket" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "support_ticket_attachment" drop constraint if exists "support_ticket_attachment_ticket_id_foreign";`);

    this.addSql(`drop table if exists "support_ticket" cascade;`);

    this.addSql(`drop table if exists "support_ticket_attachment" cascade;`);
  }

}
