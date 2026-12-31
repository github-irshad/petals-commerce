import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261231111500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "seller" add column if not exists "website" text null, add column if not exists "msme_number" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "seller" drop column if exists "website", drop column if exists "msme_number";`);
  }

}
