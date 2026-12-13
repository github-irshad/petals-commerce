import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213182306 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "attribute_set" add column if not exists "tracks_batches" boolean not null default false, add column if not exists "min_shelf_life_months" integer not null default 6;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "attribute_set" drop column if exists "tracks_batches", drop column if exists "min_shelf_life_months";`);
  }

}
