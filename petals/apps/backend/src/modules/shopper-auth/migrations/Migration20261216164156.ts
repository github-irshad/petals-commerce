import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261216164156 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "phone_otp" drop constraint if exists "phone_otp_phone_unique";`);
    this.addSql(`create table if not exists "phone_otp" ("id" text not null, "phone" text not null, "code_hash" text null, "expires_at" timestamptz null, "attempts" integer not null default 0, "locked_until" timestamptz null, "last_sent_at" timestamptz null, "sends_in_window" integer not null default 0, "window_started_at" timestamptz null, "signup_ticket_hash" text null, "signup_ticket_expires_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "phone_otp_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_phone_otp_deleted_at" ON "phone_otp" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_phone_otp_phone_unique" ON "phone_otp" ("phone") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "phone_otp" cascade;`);
  }

}
