import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226090154 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "fee_version" drop constraint if exists "fee_version_effective_from_unique";`);
    this.addSql(`create table if not exists "fee_version" ("id" text not null, "effective_from" timestamptz not null, "rules" jsonb not null, "note" text null, "created_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "fee_version_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_fee_version_deleted_at" ON "fee_version" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_fee_version_effective_from_unique" ON "fee_version" ("effective_from") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "fee_version" cascade;`);
  }

}
