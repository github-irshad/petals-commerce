import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261214063736 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "help_search_miss" drop constraint if exists "help_search_miss_audience_query_unique";`);
    this.addSql(`alter table if exists "help_entry" drop constraint if exists "help_entry_key_audience_locale_unique";`);
    this.addSql(`create table if not exists "help_entry" ("id" text not null, "kind" text check ("kind" in ('tip', 'faq')) not null, "audience" text check ("audience" in ('seller', 'shopper')) not null default 'seller', "locale" text not null default 'en', "key" text null, "pages" jsonb null, "title" text not null, "body" text not null, "rank" integer not null default 0, "is_published" boolean not null default true, "opened_count" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "help_entry_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_help_entry_deleted_at" ON "help_entry" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_help_entry_kind_audience_locale" ON "help_entry" ("kind", "audience", "locale") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_help_entry_key_audience_locale_unique" ON "help_entry" ("key", "audience", "locale") WHERE key IS NOT NULL AND deleted_at IS NULL;`);

    this.addSql(`create table if not exists "help_search_miss" ("id" text not null, "audience" text check ("audience" in ('seller', 'shopper')) not null default 'seller', "query" text not null, "count" integer not null default 1, "last_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "help_search_miss_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_help_search_miss_deleted_at" ON "help_search_miss" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_help_search_miss_audience_query_unique" ON "help_search_miss" ("audience", "query") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "help_entry" cascade;`);

    this.addSql(`drop table if exists "help_search_miss" cascade;`);
  }

}
