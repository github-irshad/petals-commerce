import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226103827 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "seller_metric" drop constraint if exists "seller_metric_seller_id_day_unique";`);
    this.addSql(`alter table if exists "seller_action" drop constraint if exists "seller_action_seller_id_unique";`);
    this.addSql(`create table if not exists "seller_action" ("id" text not null, "seller_id" text not null, "level" text check ("level" in ('warning', 'restricted', 'paused', 'suspended')) not null, "reason" text not null, "slipped" jsonb null, "started_by" text not null, "starts_at" timestamptz not null, "ended_at" timestamptz null, "ended_by" text null, "ended_reason" text null, "appeal_status" text check ("appeal_status" in ('open', 'accepted', 'rejected')) null, "appeal_text" text null, "appealed_at" timestamptz null, "appeal_note" text null, "appeal_decided_by" text null, "appeal_decided_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_action_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_action_deleted_at" ON "seller_action" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seller_action_seller_id_unique" ON "seller_action" ("seller_id") WHERE deleted_at IS NULL AND ended_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_action_seller_id_starts_at" ON "seller_action" ("seller_id", "starts_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_action_appeal_status" ON "seller_action" ("appeal_status") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "seller_metric" ("id" text not null, "seller_id" text not null, "day" text not null, "numbers" jsonb not null, "computed_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_metric_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_metric_deleted_at" ON "seller_metric" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seller_metric_seller_id_day_unique" ON "seller_metric" ("seller_id", "day") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_metric_day" ON "seller_metric" ("day") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "seller_standard" ("id" text not null, "rules" jsonb not null, "created_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_standard_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_standard_deleted_at" ON "seller_standard" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_standard_created_at" ON "seller_standard" ("created_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "seller_action" cascade;`);

    this.addSql(`drop table if exists "seller_metric" cascade;`);

    this.addSql(`drop table if exists "seller_standard" cascade;`);
  }

}
