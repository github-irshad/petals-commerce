import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213094824 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "policy_version" drop constraint if exists "policy_version_type_version_unique";`);
    this.addSql(`create table if not exists "policy_version" ("id" text not null, "type" text check ("type" in ('shopper_terms', 'privacy', 'returns', 'shipping', 'seller_agreement')) not null, "version" text not null, "effective_from" timestamptz not null, "content" text not null, "content_hash" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "policy_version_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_policy_version_deleted_at" ON "policy_version" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_policy_version_type_version_unique" ON "policy_version" ("type", "version") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_policy_version_type_effective_from" ON "policy_version" ("type", "effective_from") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "policy_version" cascade;`);
  }

}
