import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213094827 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "seller_agreement" ("id" text not null, "version" text not null, "policy_version_id" text not null, "content_hash" text not null, "signed_at" timestamptz not null, "signed_by" text not null, "signed_name" text not null, "ip" text null, "user_agent" text null, "esign_reference" text null, "seller_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "seller_agreement_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_agreement_seller_id" ON "seller_agreement" ("seller_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_agreement_deleted_at" ON "seller_agreement" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_agreement_seller_id_signed_at" ON "seller_agreement" ("seller_id", "signed_at") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "seller_agreement" add constraint "seller_agreement_seller_id_foreign" foreign key ("seller_id") references "seller" ("id") on update cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "seller_agreement" cascade;`);
  }

}
