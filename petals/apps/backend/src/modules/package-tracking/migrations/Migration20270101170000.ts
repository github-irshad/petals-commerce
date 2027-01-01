import { Migration } from "@medusajs/framework/mikro-orm/migrations";

const EVENTS = "'pickup_scheduled', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'delivery_attempted', 'rto_initiated', 'rto_in_transit', 'rto_delivered', 'lost', 'damaged', 'cancelled_by_courier'"

export class Migration20270101170000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "package_shipment" add column if not exists "booking_cancelled_at" timestamptz null, add column if not exists "attention" text null;`);
    this.addSql(`create index if not exists "IDX_package_shipment_attention" on "package_shipment" ("attention") where attention is not null and deleted_at is null;`);
    // One more event, "needs_attention". Wider than before, so the previous version still runs.
    this.addSql(`alter table if exists "shipment_event" drop constraint if exists "shipment_event_event_check";`);
    this.addSql(`alter table if exists "shipment_event" add constraint "shipment_event_event_check" check ("event" in (${EVENTS}, 'needs_attention'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "shipment_event" drop constraint if exists "shipment_event_event_check";`);
    this.addSql(`alter table if exists "shipment_event" add constraint "shipment_event_event_check" check ("event" in (${EVENTS})) not valid;`);
    this.addSql(`drop index if exists "IDX_package_shipment_attention";`);
    this.addSql(`alter table if exists "package_shipment" drop column if exists "attention", drop column if exists "booking_cancelled_at";`);
  }

}
