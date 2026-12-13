import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213132529 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "attribute_set" add column if not exists "requires_lab_report" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "attribute_set" drop column if exists "requires_lab_report";`);
  }

}
