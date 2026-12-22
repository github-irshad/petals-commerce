import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261222112746 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" add column if not exists "arrives_from" text null, add column if not exists "arrives_to" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" drop column if exists "arrives_from", drop column if exists "arrives_to";`);
  }

}
