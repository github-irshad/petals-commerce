import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225155912 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "message_preference" drop constraint if exists "message_preference_customer_id_unique";`);
    this.addSql(`alter table if exists "message_log" drop constraint if exists "message_log_event_key_unique";`);
    this.addSql(`create table if not exists "message_log" ("id" text not null, "customer_id" text not null, "event_key" text not null, "template" text not null, "channel" text check ("channel" in ('whatsapp', 'sms')) null, "fell_back" boolean not null default false, "to_last4" text null, "status" text check ("status" in ('sending', 'sent', 'failed', 'skipped')) not null default 'sending', "failure_code" text null, "resource_type" text null, "resource_id" text null, "sent_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "message_log_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_message_log_deleted_at" ON "message_log" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_message_log_event_key_unique" ON "message_log" ("event_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_message_log_customer_id_created_at" ON "message_log" ("customer_id", "created_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "message_preference" ("id" text not null, "customer_id" text not null, "order_updates_channel" text check ("order_updates_channel" in ('whatsapp', 'sms')) not null default 'whatsapp', "picks_opt_in" boolean not null default false, "picks_consent_at" timestamptz null, "picks_withdrawn_at" timestamptz null, "offers_opt_in" boolean not null default false, "offers_consent_at" timestamptz null, "offers_withdrawn_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "message_preference_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_message_preference_deleted_at" ON "message_preference" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_message_preference_customer_id_unique" ON "message_preference" ("customer_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "message_log" cascade;`);

    this.addSql(`drop table if exists "message_preference" cascade;`);
  }

}
