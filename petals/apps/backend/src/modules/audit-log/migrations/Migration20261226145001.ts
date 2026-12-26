import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226145001 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "audit_event" drop constraint if exists "audit_event_dedupe_key_unique";`);
    this.addSql(`create table if not exists "audit_event" ("id" text not null, "kind" text check ("kind" in ('admin_action', 'price', 'refund')) not null, "actor_type" text check ("actor_type" in ('admin', 'seller', 'customer', 'system')) not null, "actor_id" text null, "action" text not null, "entity_type" text null, "entity_id" text null, "before" jsonb null, "after" jsonb null, "ip" text null, "user_agent" text null, "dedupe_key" text null, "occurred_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "audit_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_audit_event_deleted_at" ON "audit_event" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_audit_event_dedupe_key_unique" ON "audit_event" ("dedupe_key") WHERE dedupe_key IS NOT NULL AND deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_audit_event_entity_type_entity_id" ON "audit_event" ("entity_type", "entity_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_audit_event_entity_id" ON "audit_event" ("entity_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_audit_event_actor_id_occurred_at" ON "audit_event" ("actor_id", "occurred_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_audit_event_kind_occurred_at" ON "audit_event" ("kind", "occurred_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_audit_event_occurred_at" ON "audit_event" ("occurred_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "audit_price" ("id" text not null, "price_set_id" text not null, "price_id" text not null, "slot" text not null, "value" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "audit_price_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_audit_price_deleted_at" ON "audit_price" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_audit_price_price_set_id" ON "audit_price" ("price_set_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_audit_price_price_id" ON "audit_price" ("price_id") WHERE deleted_at IS NULL;`);
    // Append-only (#49): the database refuses to change or delete an event.
    this.addSql(`create or replace function sbm_audit_event_append_only() returns trigger language plpgsql as $$ begin raise exception 'audit_event is append-only'; end $$;`);
    this.addSql(`drop trigger if exists "audit_event_append_only" on "audit_event";`);
    this.addSql(`create trigger "audit_event_append_only" before update or delete on "audit_event" for each row execute function sbm_audit_event_append_only();`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "audit_event" cascade;`);

    this.addSql(`drop table if exists "audit_price" cascade;`);
    this.addSql(`drop function if exists sbm_audit_event_append_only();`);
  }

}
