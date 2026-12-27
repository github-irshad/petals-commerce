import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227111650 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" add column if not exists "money_rule" text null, add column if not exists "money_rules" jsonb null, add column if not exists "discount_lines" jsonb null, add column if not exists "platform_discount" numeric null, add column if not exists "seller_discount" numeric null, add column if not exists "platform_delivery_discount" numeric null, add column if not exists "raw_platform_discount" jsonb null, add column if not exists "raw_seller_discount" jsonb null, add column if not exists "raw_platform_delivery_discount" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "order_terms" drop column if exists "money_rule", drop column if exists "money_rules", drop column if exists "discount_lines", drop column if exists "platform_discount", drop column if exists "seller_discount", drop column if exists "platform_delivery_discount", drop column if exists "raw_platform_discount", drop column if exists "raw_seller_discount", drop column if exists "raw_platform_delivery_discount";`);
  }

}
