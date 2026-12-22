import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261222161052 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "seller" add column if not exists "cod_allowed" boolean not null default true;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "seller" drop column if exists "cod_allowed";`);
  }

}
