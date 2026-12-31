import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261231113445 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "product_declaration" add column if not exists "warranty" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "product_declaration" drop column if exists "warranty";`);
  }

}
