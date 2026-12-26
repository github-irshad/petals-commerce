import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226063439 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "package_acceptance" drop constraint if exists "package_acceptance_order_id_unique";`);
    this.addSql(`create table if not exists "package_acceptance" ("id" text not null, "order_id" text not null, "seller_id" text not null, "accepted_at" timestamptz not null, "accepted_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "package_acceptance_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_acceptance_deleted_at" ON "package_acceptance" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_package_acceptance_order_id_unique" ON "package_acceptance" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_acceptance_seller_id" ON "package_acceptance" ("seller_id") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "package_cancellation" drop constraint if exists "package_cancellation_requested_by_check";`);

    this.addSql(`alter table if exists "package_cancellation" add constraint "package_cancellation_requested_by_check" check("requested_by" in ('shopper', 'admin', 'seller', 'system'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "package_acceptance" cascade;`);

    this.addSql(`alter table if exists "package_cancellation" drop constraint if exists "package_cancellation_requested_by_check";`);

    this.addSql(`alter table if exists "package_cancellation" add constraint "package_cancellation_requested_by_check" check("requested_by" in ('shopper', 'admin'));`);
  }

}
