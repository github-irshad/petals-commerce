import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213100410 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "seller_agreement" drop constraint if exists "seller_agreement_seller_id_version_unique";`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seller_agreement_seller_id_version_unique" ON "seller_agreement" ("seller_id", "version") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_seller_agreement_seller_id_version_unique";`);
  }

}
