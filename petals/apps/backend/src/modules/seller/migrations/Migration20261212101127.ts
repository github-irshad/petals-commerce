import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261212101127 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "seller" drop constraint if exists "seller_pan_hash_unique";`);
    this.addSql(`alter table if exists "seller" drop constraint if exists "seller_gstin_hash_unique";`);
    this.addSql(`drop index if exists "IDX_seller_gstin_hash";`);
    this.addSql(`drop index if exists "IDX_seller_pan_hash";`);

    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seller_gstin_hash_unique" ON "seller" ("gstin_hash") WHERE deleted_at IS NULL AND gstin_hash IS NOT NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seller_pan_hash_unique" ON "seller" ("pan_hash") WHERE deleted_at IS NULL AND pan_hash IS NOT NULL;`);

    this.addSql(`alter table if exists "seller_user" add column if not exists "email_verified_at" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_seller_gstin_hash_unique";`);
    this.addSql(`drop index if exists "IDX_seller_pan_hash_unique";`);

    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_gstin_hash" ON "seller" ("gstin_hash") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_pan_hash" ON "seller" ("pan_hash") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "seller_user" drop column if exists "email_verified_at";`);
  }

}
