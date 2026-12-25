import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261225200640 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" add column if not exists "dispatch_by" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" drop column if exists "dispatch_by";`);
  }

}
