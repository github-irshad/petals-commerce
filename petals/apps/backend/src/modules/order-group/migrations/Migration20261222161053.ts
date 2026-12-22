import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261222161053 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" add column if not exists "cod_fee" numeric not null default 0, add column if not exists "raw_cod_fee" jsonb not null default '{"value":"0","precision":20}';`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" drop column if exists "cod_fee", drop column if exists "raw_cod_fee";`);
  }

}
