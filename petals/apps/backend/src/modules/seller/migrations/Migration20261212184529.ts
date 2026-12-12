import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261212184529 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "seller" add column if not exists "notification_channels" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "seller" drop column if exists "notification_channels";`);
  }

}
