import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227113650 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "package_refund" drop constraint if exists "package_refund_kind_check";`);

    this.addSql(`alter table if exists "package_refund" add constraint "package_refund_kind_check" check("kind" in ('cancellation', 'return', 'undelivered'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "package_refund" drop constraint if exists "package_refund_kind_check";`);

    this.addSql(`alter table if exists "package_refund" add constraint "package_refund_kind_check" check("kind" in ('cancellation', 'return'));`);
  }

}
