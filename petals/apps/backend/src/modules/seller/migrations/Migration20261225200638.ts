import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225200638 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "seller" add column if not exists "dispatch_settings" jsonb null, add column if not exists "vacation_from" text null, add column if not exists "vacation_until" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "seller" drop column if exists "dispatch_settings", drop column if exists "vacation_from", drop column if exists "vacation_until";`);
  }

}
