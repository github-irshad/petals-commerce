import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261218024554 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "shopper_email_code" ("id" text not null, "customer_id" text not null, "email" text not null, "code_hash" text not null, "expires_at" timestamptz not null, "attempts" integer not null default 0, "used_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shopper_email_code_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shopper_email_code_deleted_at" ON "shopper_email_code" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shopper_email_code_customer_id_created_at" ON "shopper_email_code" ("customer_id", "created_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shopper_email_code" cascade;`);
  }

}
