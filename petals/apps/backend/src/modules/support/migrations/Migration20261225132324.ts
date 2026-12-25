import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225132324 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "support_ticket_message" ("id" text not null, "ticket_id" text not null, "author_type" text check ("author_type" in ('shopper', 'team')) not null, "author_id" text null, "body" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "support_ticket_message_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_message_ticket_id" ON "support_ticket_message" ("ticket_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_message_deleted_at" ON "support_ticket_message" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_support_ticket_message_ticket_id_created_at" ON "support_ticket_message" ("ticket_id", "created_at") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "support_ticket_message" add constraint "support_ticket_message_ticket_id_foreign" foreign key ("ticket_id") references "support_ticket" ("id") on update cascade on delete cascade;`);

    this.addSql(`alter table if exists "support_ticket" drop constraint if exists "support_ticket_status_check";`);

    this.addSql(`alter table if exists "support_ticket" add column if not exists "resolved_by" text check ("resolved_by" in ('team', 'shopper')) null, add column if not exists "reopened_count" integer not null default 0, add column if not exists "escalated_to_id" text null, add column if not exists "escalated_from_id" text null, add column if not exists "last_message_at" timestamptz null;`);
    this.addSql(`alter table if exists "support_ticket" add constraint "support_ticket_status_check" check("status" in ('new', 'acknowledged', 'waiting', 'resolved', 'escalated'));`);

    this.addSql(`alter table if exists "support_ticket_attachment" add column if not exists "message_id" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "support_ticket_message" cascade;`);

    this.addSql(`alter table if exists "support_ticket" drop constraint if exists "support_ticket_status_check";`);

    this.addSql(`alter table if exists "support_ticket" drop column if exists "resolved_by", drop column if exists "reopened_count", drop column if exists "escalated_to_id", drop column if exists "escalated_from_id", drop column if exists "last_message_at";`);

    this.addSql(`alter table if exists "support_ticket" add constraint "support_ticket_status_check" check("status" in ('new', 'acknowledged', 'resolved'));`);

    this.addSql(`alter table if exists "support_ticket_attachment" drop column if exists "message_id";`);
  }

}
