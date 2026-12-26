import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226145525 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "shopper_session" ("id" text not null, "auth_identity_id" text not null, "customer_id" text not null, "device" text not null, "signed_in_at" timestamptz not null, "last_seen_at" timestamptz not null, "expires_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shopper_session_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shopper_session_deleted_at" ON "shopper_session" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shopper_session_auth_identity_id_signed_in_at" ON "shopper_session" ("auth_identity_id", "signed_in_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shopper_session_customer_id" ON "shopper_session" ("customer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shopper_session_expires_at" ON "shopper_session" ("expires_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shopper_session" cascade;`);
  }

}
