import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225113552 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "shipment_event" drop constraint if exists "shipment_event_idempotency_key_unique";`);
    this.addSql(`alter table if exists "package_shipment" drop constraint if exists "package_shipment_order_id_unique";`);
    this.addSql(`create table if not exists "package_shipment" ("id" text not null, "order_id" text not null, "seller_id" text null, "provider" text not null, "courier_name" text not null, "awb" text not null, "tracking_url" text null, "package_status" text check ("package_status" in ('placed', 'accepted', 'ready_to_ship', 'shipped', 'out_for_delivery', 'delivered', 'delivery_failed', 'rto', 'rto_delivered', 'lost_or_damaged', 'cancelled')) not null, "fulfillment_id" text null, "shipped_at" timestamptz null, "out_for_delivery_at" timestamptz null, "delivered_at" timestamptz null, "failed_at" timestamptz null, "rto_at" timestamptz null, "rto_delivered_at" timestamptz null, "lost_at" timestamptz null, "attempts" integer not null default 0, "ndr_reason" text null, "last_event_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "package_shipment_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_shipment_deleted_at" ON "package_shipment" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_package_shipment_order_id_unique" ON "package_shipment" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_shipment_seller_id" ON "package_shipment" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_shipment_package_status" ON "package_shipment" ("package_status") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_package_shipment_provider_awb" ON "package_shipment" ("provider", "awb") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "shipment_event" ("id" text not null, "order_id" text not null, "provider" text not null, "awb" text not null, "event" text check ("event" in ('pickup_scheduled', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'delivery_attempted', 'rto_initiated', 'rto_in_transit', 'rto_delivered', 'lost', 'damaged', 'cancelled_by_courier')) not null, "raw_code" text not null, "status_before" text check ("status_before" in ('placed', 'accepted', 'ready_to_ship', 'shipped', 'out_for_delivery', 'delivered', 'delivery_failed', 'rto', 'rto_delivered', 'lost_or_damaged', 'cancelled')) not null, "status_after" text check ("status_after" in ('placed', 'accepted', 'ready_to_ship', 'shipped', 'out_for_delivery', 'delivered', 'delivery_failed', 'rto', 'rto_delivered', 'lost_or_damaged', 'cancelled')) not null, "ndr_reason" text null, "note" text null, "occurred_at" timestamptz not null, "actor_type" text check ("actor_type" in ('admin', 'provider', 'seller')) not null, "actor_id" text null, "idempotency_key" text not null, "package_shipment_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shipment_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_event_package_shipment_id" ON "shipment_event" ("package_shipment_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_event_deleted_at" ON "shipment_event" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_shipment_event_idempotency_key_unique" ON "shipment_event" ("idempotency_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_shipment_event_order_id_occurred_at" ON "shipment_event" ("order_id", "occurred_at") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "shipment_event" add constraint "shipment_event_package_shipment_id_foreign" foreign key ("package_shipment_id") references "package_shipment" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "shipment_event" drop constraint if exists "shipment_event_package_shipment_id_foreign";`);

    this.addSql(`drop table if exists "package_shipment" cascade;`);

    this.addSql(`drop table if exists "shipment_event" cascade;`);
  }

}
