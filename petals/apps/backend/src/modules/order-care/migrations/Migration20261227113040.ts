import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227113040 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "package_refund" add column if not exists "breakdown" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "package_refund" drop column if exists "breakdown";`);
  }

}
