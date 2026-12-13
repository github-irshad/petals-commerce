import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213104416 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "listing_review" drop constraint if exists "listing_review_decision_check";`);

    this.addSql(`alter table if exists "listing_review" add constraint "listing_review_decision_check" check("decision" in ('submitted', 'approved', 'sent_back', 'deactivated', 'price_change', 'edited'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "listing_review" drop constraint if exists "listing_review_decision_check";`);

    this.addSql(`alter table if exists "listing_review" add constraint "listing_review_decision_check" check("decision" in ('submitted', 'approved', 'sent_back', 'deactivated', 'price_change'));`);
  }

}
