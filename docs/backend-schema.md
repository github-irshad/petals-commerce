# Backend schema

The data we add on top of Medusa 2.x: custom modules, their entities, the links to Medusa's own modules, and indexes. Medusa's built-in tables (product, cart, order, customer, inventory, pricing, sales channel and so on) are not repeated here. See the [Medusa data model docs](https://docs.medusajs.com/resources/commerce-modules) for those.

Related: [architecture.md](architecture.md) (module list and sprints), [PRD.md](PRD.md), root [CLAUDE.md](../CLAUDE.md).

> **Status:** planned. Each module is designed in full when its sprint starts. Update this file in the same PR as the module's models and migrations, and keep it matching the code.

---

## 1. Conventions

| Rule | Detail |
|---|---|
| Where | One folder per module in `petals/apps/backend/src/modules/<module>/`, models in `models/`, generated migrations in `migrations/` |
| Models | `model.define()` from `@medusajs/framework/utils`. Medusa adds `created_at`, `updated_at` and `deleted_at` (soft delete) to every model |
| IDs | `model.id({ prefix })` with a short prefix per entity (listed below), e.g. `sel_01J…` |
| Table names | snake_case, singular (`seller`, `seller_user`) |
| Cross-module relations | **Module links** (`defineLink` in `src/links/`), never foreign keys between modules. Query across them with `query.graph` |
| Money | Medusa `bigNumber` in INR, the same way Medusa stores prices. Percentages as `bigNumber` (e.g. `18` for 18%) |
| Dates | `dateTime`, stored in UTC; shown in IST |
| Enums | `model.enum([...])`. Add new values; never rename or remove a value in use |
| Seller ownership | Every seller-owned record carries `seller_id` (own model) or a link to `seller` (Medusa model). Every seller route filters by the signed-in seller |
| Sensitive data | Bank and KYC fields encrypted at the application layer; document files in the **private** bucket, stored as file keys, never public URLs |
| Indexes | On every foreign key and common filter: `seller_id`, `customer_id`, `status`, `sales_channel_id`, dates used in jobs |
| Migrations | Backward-compatible only: add first, remove in a later release. Never edit a migration that may have run |

---

## 2. ERD

### 2.1 Built (Sprint 1)

Custom tables in full; Medusa tables (upper case) show only the columns we rely on. Dashed lines are **module links** (separate link tables, no foreign keys across modules); solid lines are relations inside one module. Every table also has `created_at`, `updated_at` and `deleted_at`.

```mermaid
erDiagram
  SALES_CHANNEL ||..o| brand_config : "link 1–1"
  API_KEY }o..o{ SALES_CHANNEL : "publishable key scope"
  brand_config {
    text id PK "bcfg_"
    text handle UK
    text name
    text domain
    text legal_name
    text head_office_address
    jsonb branch_addresses
    text theme_key
    int return_window_days "default 3 for SBM"
    jsonb return_rules
    jsonb shipping_rules
    jsonb dispatch_rules
    bool cod_enabled
    text support_email
    text support_phone
    jsonb grievance_officer
    jsonb notification_templates
  }

  seller ||--o{ seller_user : has
  seller ||..o{ PRODUCT : "link 1–many"
  seller ||..o{ STOCK_LOCATION : "link 1–many"
  seller ||..o{ ORDER : "link 1–many (per package)"
  seller {
    text id PK "sel_"
    text handle UK
    text display_name
    text legal_name
    text city
    text state "KL, MH…"
    enum status "draft…approved…suspended"
  }
  seller_user {
    text id PK "selu_"
    text seller_id FK
    text email UK
    text name
    text phone
    enum role "owner | staff"
    enum status "invited | active | disabled"
  }

  PRODUCT_CATEGORY }o..o| attribute_set : "link many–1"
  attribute_set ||--o{ attribute : has
  attribute ||--o{ attribute_value : has
  PRODUCT ||..o{ attribute_value : "link 1–many, cascade delete"
  attribute_set {
    text id PK "aset_"
    text handle UK
    text name
    text description
  }
  attribute {
    text id PK "attr_"
    text attribute_set_id FK
    text code "unique per set"
    text label
    enum type "text | number | boolean | select | multi_select"
    jsonb options
    text unit
    bool is_required
    bool is_filterable
    bool is_variant_axis
    int rank
  }
  attribute_value {
    text id PK "aval_"
    text attribute_id FK
    jsonb value
  }

  PRODUCT ||--o{ PRODUCT_VARIANT : has
  PRODUCT }o--o| PRODUCT_TYPE : "GST rate rule"
  PRODUCT }o--o{ PRODUCT_CATEGORY : in
  PRODUCT }o--o{ SALES_CHANNEL : "sold in"
  STOCK_LOCATION }o--o{ SALES_CHANNEL : serves
  TAX_REGION ||--o{ TAX_RATE : "India, provider tp_gst_india"
  TAX_RATE }o--o{ PRODUCT_TYPE : "rule (Apparel, Footwear, Fabrics)"
```

### 2.2 Planned

```mermaid
erDiagram
  PRODUCT ||..o| listing : "link (Seller S1)"
  PRODUCT ||..o| curation : "link (Sprint 2)"
  PRODUCT_VARIANT ||..o{ batch : "link (Seller S2)"
  CUSTOMER ||..o{ wishlist_item : "customer_id (#86)"
  order_group ||..o{ ORDER : "link (Sprint 4, ADR-004)"
  seller ||--o{ payout_ledger_entry : "Seller S4"
  seller ||--o{ payout : "Seller S4"
  ORDER ||..o{ shipment_event : "Sprint 5 (lifecycles §3)"
  RETURN ||..o| claim : "Seller S5 (lifecycles §8)"
```

Statuses for every entity are in [lifecycles.md](lifecycles.md).

Sprint numbers follow the board's build order: Sprint 1 → Seller S1 → Seller S2 + Sprint 2 → Sprints 3–5 → Seller S3–S5 → Sprint 6.

---

## 3. Sprint 1: multi-brand core

### 3.1 `brand-config` (board #26) ✅ built

Module `brand_config` in `src/modules/brand-config`. Read it with `getBrandConfigForSalesChannels()` (`src/lib/brand-config.ts`); shoppers get the public fields from `GET /store/v1/brand-config`, admins edit through `GET/POST /admin/v1/brand-configs[/:id]` (Zod whitelist, `updateBrandConfigWorkflow` with compensation; a JSON column is replaced as a whole, so a key left out is removed, EC-306). Admin screen (board #194): **Settings → Brands** (`src/admin/routes/settings/brands`) edits name, domain, legal details (EC-282), return window, cash on delivery, support contacts and the grievance officer with inline validation, and warns while a legally required detail is empty or still a placeholder (`src/lib/brand-legal.ts`); return and shipping rule JSON stays API-only until their own screens.

One record per brand. A brand = sales channel + publishable key + this record + a storefront theme.

**`brand_config`** (prefix `bcfg`)

| Field | Type | Notes |
|---|---|---|
| `id` | id | |
| `handle` | text, unique | `selected-by-mike` |
| `name` | text | Display name |
| `domain` | text, nullable | `selectedbymike.in` |
| `legal_name`, `head_office_address` | text, nullable | Who runs the shop (EC-282, E-Commerce Rules 4(2)); shown in the footer and on the contact and grievance pages, left out while empty |
| `branch_addresses` | json, nullable | List of postal addresses, up to 20 (EC-282); null = no branches |
| `theme_key` | text | Which storefront theme file to load |
| `return_window_days` | number | Default window; products can be stricter |
| `announcement` | text, nullable | One service fact on the shop's announcement bar (#142); empty = "Hand-picked by Mike · N-day returns" |
| `return_rules` | json | Non-returnable categories, tag-code rule, batch match for beauty |
| `dispatch_rules` | json, nullable | Platform holidays (#116, schema `DispatchRules`): `holidays` as `date` and `name` |
| `shipping_rules` | json | Delivery rules (#87, schema `ShippingRules` in `src/lib/delivery/rules.ts`): `provider` (`manual`), `slab_g`, `default_item_weight_g`, `volumetric_divisor`, `max_package_g`, `fallback_origin_pincode`, `zones` (local, regional, national, special: `first_slab`, `extra_slab`, `transit_days_min`, `transit_days_max`), `blocked_pincodes`, `blocked_prefixes`, and since #117 `cod_blocked_pincodes`, `cod_blocked_prefixes` and `avoid_couriers` (`pincode` or prefix, `courier`) |
| `cod_enabled` | boolean | Brand-level switch; `src/lib/cod.ts` decides per order (#89) |
| `cod_rules` | json | Cash on delivery (#89, schema `CodRules`): `fee` (₹, GST included, charged inside delivery), `max_order_total` (₹, fee included); null = ₹49 and ₹5,000 (seeded by `sbm-cod-rules`) |
| `max_shopper_sessions` | int | Devices a shopper can be signed in on at once (#206), 1 to 20, default 5 |
| `support_email`, `support_phone` | text | Shown in emails and help |
| `support_whatsapp` | text, nullable | WhatsApp chat in the help centre (#93), stored as +91 and 10 digits; empty hides the link |
| `grievance_officer` | json | `name`, `email`, `address`, and since EC-282 `designation` and `phone` (legal requirement; missing on older rows) |
| `notification_templates` | json | Template ids per event, per channel |

Link: `sales_channel` 1–1 `brand_config`. Read in routes from the publishable key's sales channel.

### 3.2 `attribute-set` (board #27) ✅ built

Module `attribute_set` (`src/modules/attribute-set`), links category ↔ set and product ↔ values (values cascade-delete with the product). `getAttributeSetForCategory()` walks up to the nearest parent with a set; `buildAttributeSchema()` makes a strict Zod schema from it; `setProductAttributesWorkflow` validates and replaces a product's values (nothing saved on failure). Routes: `GET /admin/v1/attribute-sets`, `GET/POST /admin/v1/products/:id/attributes`, `GET /store/v1/products/:id/attributes`, `GET /store/v1/product-categories/:id/filters`. Launch categories and sets: migration script `sbm-catalogue-structure.ts` (data in `src/lib/catalogue.ts`). Demo catalogue: `npx medusa exec ./src/scripts/seed-sbm-demo.ts` (14 products, Demo seller). Variant-axis attributes (size, colour, volume) are product options, not stored values.


Product attributes per category, so no attribute is hard-coded (fabric, fit, skin type, shade, volume…).

**`attribute_set`** (prefix `aset`): `id`, `name`, `handle` (unique), `description`, `requires_lab_report` (boolean, default false; #85).

**`attribute`** (prefix `attr`)

| Field | Type | Notes |
|---|---|---|
| `id` | id | |
| `attribute_set` | belongsTo | |
| `code` | text | `fabric`, `skin_type`; unique within the set |
| `label` | text | Shown to shoppers and sellers |
| `type` | enum | `text`, `number`, `boolean`, `select`, `multi_select` |
| `options` | json, nullable | Allowed values for select types |
| `unit` | text, nullable | `ml`, `g`, `cm` |
| `is_required` | boolean | Seller form blocks submit when missing |
| `is_filterable` | boolean | Shown as a storefront filter after a category is chosen |
| `is_variant_axis` | boolean | Used as a Medusa product option (size, shade, volume) |
| `rank` | number | Order in forms |

**`attribute_value`** (prefix `aval`): `id`, `attribute` (belongsTo), `value` (json: string, number, boolean or array). Indexed on `attribute_id`.

Links: `product_category` 1–1 `attribute_set` (children inherit the nearest parent's set); `product` 1–many `attribute_value`.

Validation: a Zod schema is built from the set at request time. Seed script loads sets for each launch category.

### 3.3 `seller` (board #96, extended in Seller S1) ✅ core built

Built in #96: `seller` (handle, display name, legal name, city, state, status; `cod_allowed`, default true, #89: admin can turn cash on delivery off for all of a seller's products, `POST /admin/v1/sellers/:id/cod`) and `seller_user` (email, name, phone, role, status), links seller ↔ product / stock location / order, and the rule that every product has a seller (`src/workflows/hooks/product-seller.ts`: product creation needs `additional_data.seller_id`, otherwise it is rolled back). Seller Centre API under `/seller/v1/*` with auth actor type **`seller_user`**; every route resolves the seller with `getSellerContext()` and filters by it (other sellers' records are 404). Admin: `GET/POST /admin/v1/sellers` (`?q=` searches name or handle), `GET /admin/v1/sellers/:id`, `POST /admin/v1/sellers/:id/users` (invite), `GET/POST /admin/v1/products/:id/seller` (who sells it; move to another seller, #192). Admin screens (#192): **Products → Add for a seller** creates a draft with one variant for the chosen seller, and a **Seller** box on each product page shows and changes the seller. Sign-up (#97, built; GSTIN and PAN hashes are unique per seller at database level; `seller_user.email_verified_at` stays empty until the email is confirmed, manually at launch): a seller login (`POST /auth/seller_user/emailpass/register`, with password rule, rate limit and Turnstile) then `POST /seller/v1/register` creates a draft seller and an owner user; steps 1–3 save business details (GSTIN/PAN encrypted, ADR-005), pickup/registered address (`seller_address`) and bank account (`seller_bank_account`, number encrypted) with save and resume (`GET /seller/v1/onboarding`). Documents (#100, built): `POST /seller/v1/onboarding/documents/profile` (selling categories, sells other brands, grievance contact → required list) and `POST /seller/v1/onboarding/documents` (multipart; bytes checked, photos re-encoded with sharp, AES-256-GCM encrypted, private bucket, replaces previous of the same type); admin `GET /admin/v1/sellers/:id/documents[/:documentId/file]`. Agreement (#103) and verification checks (#102) are built. Still to come: two-step login (`authenticate(..., { requireMfa })`), CORS for `/seller`. Orders get their seller when checkout splits the cart (Sprint 4).


**`seller`** (prefix `sel`)

| Field | Type | Notes |
|---|---|---|
| `id` | id | |
| `handle` | text, unique | Public seller page slug |
| `display_name` | text | Shown on product pages |
| `city`, `state` | text | "[Seller A] · Kochi" |
| `status` | enum | `draft`, `submitted`, `in_review`, `needs_changes`, `approved`, `restricted`, `paused`, `suspended` |
| `business_type` | enum | `individual`, `proprietorship`, `partnership`, `llp`, `private_limited` |
| `legal_name` | text | From GST records |
| `gstin`, `pan` | text, encrypted | Unique (on a hash) to catch repeat accounts |
| `gstin_verified_at`, `pan_verified_at` | dateTime, nullable | |
| `onboarding_step` | number | 1–5, for save and resume |
| `vacation_from`, `vacation_until` | text, nullable | India dates: first day away and first day back (#116) |
| `dispatch_settings` | json, nullable | Working days, cut-off time, packing days, own holidays (#116, schema `DispatchSettings`); null = defaults |
| `approved_at` | dateTime, nullable | |

**`seller_user`** (prefix `selu`): `id`, `seller` (belongsTo), `name`, `phone`, `email`, `role` (`owner`, `staff`). Linked to a Medusa auth identity with actor type `seller`. Indexed on `seller_id`, unique on `phone`.

**`seller_email_code`** (prefix `secode`, built in #201): `seller_user_id`, `code_hash` (keyed HMAC, never the code), `expires_at` (10 min), `attempts` (max 5), `used_at`. A seller user must confirm their email by code before any `/seller/v1` route except reading progress; an unconfirmed draft sign-up older than `SELLER_UNVERIFIED_RELEASE_DAYS` (default 3) is released when someone registers the same email.

**`seller_device`** (prefix `sdev`, built in #130): `seller_id`, `device_hash` (keyed HMAC of a random id in an HTTP-only Seller Centre cookie; unique per seller, at most 50). `seller.id_clashes` (JSON `[{seller_id, on, at}]`) keeps GSTIN and PAN tries refused because another seller has them.

**`seller_contact_change`** (prefix `scch`, built in EC-305): `seller_id`, `before` and `after` (JSON `{contact, website, msme_number}` as shoppers saw them), `changed_by` (seller user), `created_at`. Added on every change through `POST /seller/v1/settings/public-details`; rows are never changed. Earlier phones and emails count in the repeat-account check, and our team sees the last 20 under admin → Seller applications → the seller.

**`seller_change`** (prefix `schg`, built in #131): `seller_id`, `kind` (`bank`, `business`, `close`), `status` (`pending`, `approved`, `rejected`, `cancelled`; one `pending` per seller and kind), `details` (JSON; the bank account is its inactive `seller_bank_account` row, a GSTIN is encrypted), `requested_by`, `decided_by`, `decided_at`, `decision_note`. `seller.payouts_held_until`: no payout before it (set 24 hours ahead by a bank change; payouts, #121, must read it and hold while a bank change is `pending`).

**Seller health** (module `seller_health`, built in #129): **`seller_metric`** (prefix `smet`; one row per seller and India date): `numbers` (JSON `{metric: {count, total}}`), `computed_at`. **`seller_action`** (prefix `sact`; one with `ended_at` null per seller): `level` (`warning`, `restricted`, `paused`, `suspended`), `reason`, `slipped`, `started_by` (`system` or an admin), `starts_at`, `ended_at`, `ended_by`, `ended_reason`, `appeal_status` (`open`, `accepted`, `rejected`), `appeal_text`, `appealed_at`, `appeal_note`, `appeal_decided_by`, `appeal_decided_at`. **`seller_standard`** (prefix `sstd`): one row per version of the targets, the newest in force.

**`seller_check`** (prefix `schk`, built in #102): append-only, one row per verification decision (also the audit trail; the latest row per subject is the current state). Types add `email` and `decision` (status `approved`/`changes_requested`/`rejected`); `subject_id` is the user id, GSTIN/PAN lookup hash, bank account id or document id, so a changed detail needs a new check. Seller gets `approved_at`, `approved_by`, `review_note`. Admin routes: `GET /admin/v1/seller-verification`, `GET /admin/v1/sellers/:id/verification`, `POST …/verification/checks`, `POST …/verification/decision`. Original design: one row per verification check, so manual and automatic checks share one model (decided 12 Dec 2026: manual at launch). `id`, `seller`, `type` (`gstin`, `pan`, `bank_account`, `document`, `identity_call`), `subject_id` (bank account or document id, nullable), `status` (`pending`, `verified`, `rejected`), `method` (`manual`, `provider`), `provider_id` (nullable, e.g. a future GSTIN-lookup vendor), `result` (json, provider response, nullable), `notes`, `checked_by` (admin user id), `checked_at`. A seller can be approved only when every required check is `verified`. Index on `(seller_id, type)`.

**`seller_bank_account`** (prefix `sbank`): `id`, `seller`, `account_holder`, `account_number` (encrypted), `ifsc`, `verified_at`, `is_active` (verification lives in `seller_check`; penny-drop results are stored there when that provider is added). Changing it sets the seller back to review for payouts.

**`seller_address`** (prefix `sadr`): pickup and registered addresses. `type` (`pickup`, `registered`), address fields, `pincode`. A pickup address maps to a Medusa stock location.

**`seller_document`** (prefix `sdoc`, built in #100): `id`, `seller`, `type` (`gst_certificate`, `pan_card`, `cancelled_cheque`, `brand_authorisation`, `cosmetic_licence`), `file_key` (generated, private bucket, contents encrypted), `mime_type`, `size_bytes`, `sha256`, `status` (`uploaded`, `accepted`, `rejected`, `replaced`), `review_note`, `reviewed_by`, `reviewed_at`. Seller also gets `selling_categories`, `sells_other_brands`, `grievance_contact` (customer care and complaints, public) and, for shoppers (#281), optional `website` and `msme_number` (Udyam).

**`seller_agreement`** (prefix `sagr`, built in #103): `id`, `seller`, `version`, `policy_version_id`, `content_hash` (SHA-256 of the exact text), `signed_at`, `signed_by` (seller user), `signed_name` (typed signature), `ip`, `user_agent`, `esign_reference` (for a future e-sign provider). Append-only. The text lives in the **`policy`** module's `policy_version` (built in #103; v1.0 in `src/legal/seller-agreement-v1.ts`, seeded by the `policy-seller-agreement-v1` migration script). Routes: `GET /seller/v1/agreement`, `POST /seller/v1/agreement/accept` (step 5; submits the application), `GET/POST /admin/v1/policies`.

Links (Medusa modules): `seller` 1–many `product`, `seller` 1–many `stock_location`, `seller` 1–many `order` (one order per seller package, see 5.2), `seller_user` 1–1 auth identity.

Indexes: `seller.status`, `seller_user.seller_id`, `seller_document(seller_id, status)`.

---

## 4. Seller S1–S2 and Sprint 2: catalogue

### 4.1 `product-approval` (board #104, built)

Built as described below, plus: `listing_review` has `actor_type` (`admin`, `seller`, `system`) and the decision `price_change`; the listing decides the Medusa product status (draft → `draft`, pending → `proposed`, live → `published`, sent_back → `rejected`, inactive → `draft`), so the Store API (published only) shows live products only, and a status changed any other way is put back by the `listing-guard` subscriber. New products get a listing in the product-seller hook; existing ones from the `product-listings-backfill` migration script. Routes: `POST /seller/v1/products/:id/{submit,deactivate}`, `GET /admin/v1/listings`, `GET /admin/v1/products/:id/listing`, `POST /admin/v1/products/:id/listing/decision`.
Seller product create and edit (#28): `POST /seller/v1/products` (draft with options, variants, ₹ prices and stock), `GET/POST/DELETE /seller/v1/products/:id` (details, edits of a live product go back to review, delete only when not live or pending), `POST /seller/v1/products/:id/variants/:variantId` (price, SKU, stock). Photos (#30): `POST /seller/v1/products/:id/images` (multipart, re-encoded to WebP by the media file provider, up to 10 per product) and `DELETE /seller/v1/products/:id/images/:imageId`; locked while pending, a live product goes back to review. Stock lives at the seller's own stock location (`ensureSellerStockLocation`: from the pickup address, linked to the seller and the brands' sales channels; created on approval or the first product). Admin screen (board #105): **Products → Review queue** (`src/admin/routes/product-review`), tabs per status, a drawer with photos, description, category, variants and prices, then Approve / Send back (reason) / Deactivate and the history; the same panel is a widget on each product page (`product.details.side`).

**`listing`** (prefix `lst`)

| Field | Type | Notes |
|---|---|---|
| `id` | id | |
| `status` | enum | `draft`, `pending`, `live`, `sent_back`, `inactive` |
| `submitted_at`, `reviewed_at` | dateTime, nullable | |
| `reviewed_by` | text, nullable | Admin user id |
| `sent_back_reason` | text, nullable | Shown to the seller |
| `approved_price_snapshot` | json | Prices at approval; a change over 30% sets `pending` |

**`listing_review`** (prefix `lrev`): history of each decision (`listing`, `decision`, `reason`, `reviewer`, `at`).

Link: `product` 1–1 `listing`. Only `live` products are added to the brand's sales channel. Index on `status`.

### 4.1b `compliance` (board #29, built)

**`product_declaration`** (prefix `pdec`, link 1–1 product): Legal Metrology label details an e-commerce site must show (Packaged Commodities Rules 6(1), 6(10), 6(10A)): `generic_name`, `manufacturer`, `packer`, `importer` (`{ name, address }`; importer required when `country_of_origin` isn't IN), `country_of_origin` (ISO alpha-2), `net_quantity` (`{ value, unit }`), `mrp` (`{ [variant_id]: ₹ }`, never below the selling price), `consumer_care` (`{ name, phone, email, address }`), `manufactured_on` (YYYY-MM, optional online), `dimensions`, `warranty` (EC-285: terms or "No warranty"; empty = not said, and the product page leaves it out). `declarationProblems()` lists what's missing; sending for review and approving are refused until it's empty, and a selling price above the MRP is refused. Routes: `GET/POST /seller/v1/products/:id/declaration` (locked while pending; a change to a live product sends it back to review), `GET/POST /admin/v1/products/:id/declaration`; admin widget "Legal details" on each product page.

### 4.1d Shop listing and search (board #32, built)

`GET /store/v1/products` (`src/lib/store-listing.ts`) returns product cards for category pages and search: category (with sub-categories, via `mpath`), `q` (title, subtitle, description; `%` and `_` are literal), price range, Mike's picks, on sale, and the category's own filters (`attr[code]`, only `is_filterable` attributes of its set: variant-axis ones match product option values, others match stored attribute values). Sort: featured (Mike's picks, then newest), newest, price low/high. 24 per page, at most 48. One parameterised SQL query returns the page, the total and each card's price (lowest across variants, counting active public sale price lists; no N+1). Index added: `product_category_product (product_category_id)` (curation module migration). Search is `ILIKE` for launch; move to a search provider (or `pg_trgm`) when the catalogue grows. No "brand" filter yet: products don't have a brand field.

### 4.1e Product brand (board #204, built)

Module `product_brand` (`src/modules/product-brand`): **`product_brand`** (prefix `pbr`): `name`, `handle` (unique, lowercase slug; "FabIndia" and "Fabindia" are one brand). Link: product many–1 `product_brand` (`src/links/product-maker-brand.ts`, indexed on `product_brand_id`). This is the maker's brand a product is sold under (we curate, never rebrand), not our storefront brand (`brand_config`). Set by the seller (`POST /seller/v1/products/:id/brand`; own products, locked while under review, a change on a live product goes back to review) or the admin (`GET/POST /admin/v1/products/:id/brand`, product-page widget). Shown on product cards (`brand`) and the product page (`/store/v1/products/:id/curation` → `brand`); filter `GET /store/v1/products?brand=<handle>`; filter options `GET /store/v1/brands` (brands with visible products, optional category). Optional for now.

### 4.1c Pricing, sales and coupons (board #31, built)

- **Seller price:** each variant's base INR price (no price list, no rules) is the seller's price. Approval snapshots, the 30% re-review check and the MRP check read only base prices (`isBasePrice`, `BASE_PRICE_FIELDS` in `src/lib/listing.ts`).
- **Sales:** run by the admin as Medusa **price lists** of type `sale` (dates, customer groups). The Store API returns `calculated_price` with `calculated_amount`, `original_amount` and `price_list_type: "sale"`. A sale price above the variant's MRP is refused on `POST /admin/price-lists` and `POST /admin/price-lists/:id/prices/batch` (`saleWithinMrp`). A sale doesn't send the product back to review. Who pays for a sale (platform or seller) is decided with seller-funded promotions, which are out of scope for now (PRD).
- **Coupons:** Medusa **promotions** (codes, percentage or fixed, order or item), applied to the cart with `POST /store/carts/:id/promotions`. Who pays is a money rule (#266, §`commission`): the promotion's metadata `sbm_money` (`platform_share_percent`, `influencer`, `min_cart_value`; null follows the rules) is set with `POST /admin/v1/promotions/:id/money`. `src/lib/discounts.ts` splits each line's discount between us and the seller, and holds the limits (`src/workflows/hooks/coupon-limits.ts` when saving a coupon or adding a code; `src/api/coupon-guard.ts` before paying).

### 4.2 `curation` (board #84, #85)

**`product_curation`** (module `curation`, prefix `cur`; built in #84): `is_mikes_pick` (boolean, indexed), `why_picked` (text, max 160), `size_fit_note` (text, max 300), `size_guide` (json `{ columns, rows }`), `pairs_with_product_ids` (json array, max 6), `returnable` (boolean, default true), `ships_in_days` (int 1–15, default 3). Link: `product` 1–1 `product_curation`. Admin only (`/admin/v1/products/:id/curation`); the product page reads `/store/v1/products/:id/curation`, which adds the seller's name and city and "Only N left" (3 or fewer, per variant, from stock in the storefront's sales channel). 

**`product_lab_report`** (module `curation`, prefix `labr`; built in #85): `lab_name`, `nabl_certificate_no`, `report_date` (`YYYY-MM-DD`, not in the future), `batch_no`, `file_key`, `file_size`, `file_sha256`. Link: `product` 1–1 `product_lab_report`. Required before review (submit and approve) when the product's attribute set has `requires_lab_report` (skin care and hair care, set by the `sbm-catalogue-lab-reports` migration script; never a hard-coded category list). The PDF is checked by its bytes (no scripts, attachments or encryption), encrypted (`encryptFile`, key-bound) and stored in private storage at `products/<product_id>/lab-report/<uuid>.pdf.enc`; a replaced PDF is deleted. Sellers edit their own (locked while under review; a live product goes back to review); admins edit any. The product page reads `/store/v1/products/:id/lab-report`, and "View full report" opens `/store/v1/products/:id/lab-report/file` (inline PDF, rate-limited).

**`size_guide`** (prefix `szg`): `id`, `name`, `category_handle`, `table` (json), `how_to_measure` (text).

### 4.3 `batch` (board #110, built)

Module `stock_batch` (`src/modules/stock-batch`). **`batch`** (prefix `bat`):

| Field | Type | Notes |
|---|---|---|
| `id` | id | |
| `variant_id`, `product_id`, `seller_id` | text | References, set once; read-only link variant → batches (`src/links/variant-batches.ts`) |
| `batch_number` | text | Unique per variant (index) |
| `made_on`, `best_before` | text `YYYY-MM` | As printed on the pack |
| `expires_at` | dateTime | End of the best-before month |
| `quantity` | number | Units left in this batch |
| `status` | enum | `live`, `off_sale`, `expired`, `recalled` |

Indexes: `(variant_id, batch_number)` unique, `(expires_at, status)`, `seller_id`. Which products count by batch is set on the attribute set: `tracks_batches` and `min_shelf_life_months` (default 6; skin and hair care, migration script `sbm-catalogue-batches`). Variant stock at the seller's location is always the sum of `live` batches (`syncBatchStockWorkflow`, run after every batch change); for these products the plain stock edit is refused and new products start at 0. Rules in `src/lib/batches.ts`: `statusNow` (under the minimum → `off_sale`, past best before → `expired`), `allocateFefo` (earliest expiry first; to be called when packages are packed, Sprint 5, which also records the batch on the order and invoice). Daily job `batch-shelf-life` (00:30 IST) moves statuses and resyncs stock. Routes: `GET /seller/v1/products/:id/batches`, `POST /seller/v1/products/:id/variants/:variantId/batches`, `POST /seller/v1/products/:id/batches/:batchId` (quantity or recall). The lab report stays per product (#85) for now; per-batch reports are a follow-up.

### 4.4 `help-content` (board #112)

**`help_item`** (prefix `help`): `id`, `audience` (`seller`, `shopper`), `type` (`tip`, `faq`, `announcement`), `page_key`, `locale` (default `en`), `title`, `body` (sanitised rich text), `rank`, `published_at`. Index on `(audience, page_key, locale)`.

Built as `help_entry` / `help_search_miss` (module `help`, #112). Shopper side (#184): the same tables with `audience = shopper`; an FAQ's `pages` are help centre topics (`common`, `orders`, `returns`, `payments`, `account`, `lab-reports`, `selling`). Public `GET /store/v1/help[?page=]` and `GET /store/v1/help/search?q=` (misses counted per audience, never for queries that look like an email, a phone number or 6+ digits; at most 500 distinct terms per audience, existing ones keep counting; daily job `help-search-miss-purge` deletes terms not seen for 180 days and one-off terms after 30; admin insights per audience, `GET /admin/v1/help/insights?audience=`); admin edits them in Help texts → Shop help centre. Starter questions: `src/lib/shopper-help-content.ts`, seeded by migration script `sbm-shopper-help` (adds only missing questions, deleted ones included). Help texts are shared across brands for now; per-brand help would add a sales channel column.

---

## 5. Sprints 3–5: shopper side

### 5.1 Auth and accounts

**`shopper-messages`** (board #92, built; `src/modules/shopper-messages`): **`message_preference`** (prefix `mpref`): `customer_id` (unique among live rows), `order_updates_channel` (`whatsapp`, `sms`; which goes first, the other is the fallback; order updates can't be turned off), `picks_opt_in`, `picks_consent_at`, `picks_withdrawn_at`, `offers_opt_in`, `offers_consent_at`, `offers_withdrawn_at` (opt-ins default off). Created the first time from the sign-up choices (`metadata.whatsapp_updates`, the old `metadata.message_prefs`); written only through `/store/v1/account/messages` (and the profile route's `message_prefs`, which now writes here). **`message_log`** (prefix `mlog`): `customer_id`, `event_key` (unique: event + record, e.g. `order-shipped:psh_…`), `template`, `channel`, `fell_back`, `to_last4`, `status` (`sending`, `sent`, `failed`, `skipped`), `failure_code` (a code, never a provider message), `resource_type`, `resource_id`, `sent_at`; index `(customer_id, created_at)`. No message text and no full number are stored here (Medusa's own notification row holds the text and is erased with the account). Both are in the data download (`messages`) and hard-deleted on account erasure.

**`otp-auth`** provider (board #33): **`otp_challenge`** (prefix `otp`): `id`, `phone_hash`, `code_hash`, `purpose` (`sign_in`, `checkout`, `change_number`), `attempts`, `locked_until`, `expires_at`, `consumed_at`, `ip`. Codes are hashed, expire in minutes, 3 wrong tries lock for 15 minutes. Index on `(phone_hash, created_at)`. Rows older than 30 days are deleted by a job.

**`wishlist`** (board #86, built): **`wishlist_item`** (prefix `wli`): `id`, `customer_id`, `product_id`. Saved by product, not size (the size is picked when adding to the bag), so no `variant_id`. Unique on `(customer_id, product_id)` among live rows; index on `(customer_id, created_at)`. Every query is scoped to the signed-in customer; at most 200 per shopper. No link table: cards come from the store listing restricted to the saved ids, so unpublished or other-channel products drop out. In the data download and erased with the account (#39).

Customer profile extras (birthday, sizes, consent, 18+ confirmation) go in Medusa customer `metadata` until they need filtering; then they move to a small `customer-profile` module.

### 5.2 Orders, delivery and COD

- **Built (#209, ADR-007):** module `order_group` (`src/modules/order-group`): `order_group` (`ogrp`: `display_id` serial, `customer_id`, `cart_id` unique, `checkout_order_id` unique, `currency_code`, `total`) and `payment_allocation` (`palloc`: `order_group_id`, `order_id` unique, `seller_id`, `amount`); link `order_group` 1–many `order` (seller orders). One seller in the bag: the placed order is the seller order. Several: one order per seller (lines copied as priced, delivery shared by package charge, stock holds moved), and the placed order is kept as an archived checkout record (`metadata.sbm_checkout`) holding the payment. Seller orders carry `metadata.sbm_order_group_id`. Grouping never trusts order metadata (shoppers can set bag metadata, which Medusa copies to the order): it decides from the cart link and the `order_group` row, and `sbm_*` keys are refused in bag and line metadata. A split that fails part-way undoes what it did before failing. **`order_terms`** (#202, built in the same module): one row per seller order (`order_id` unique, `order_group_id`, `seller_id`, `fee_rule` (`launch-2026-12` until #119), `commission_percent`, `fixed_fee`, `fee_gst_percent`, `delivery_zone`, `weight_slab_g`, `delivery_charge`, `arrives_from` and `arrives_to` (the delivery promise shown at checkout, #177), `return_window_days`, `cod`, `cod_fee` (this order's share of the COD fee inside its delivery charge, #89), `shopper_terms_version`, `returns_policy_version`, `privacy_version`, `seller_agreement_version` (latest the seller signed), `placed_at`), written when the checkout is grouped and never updated. Account erasure unlinks order groups too.
- **One package per seller.** At checkout the cart is split by seller; each seller's items become their own Medusa order in an **order group** (`order_group`, prefix `ogrp`: `id`, `display_id` (sequential, shown to the shopper), `customer_id`, `cart_id`, `payment_reference`). Link: `order_group` 1–many `order`; `seller` 1–many `order`. Decided 12 Dec 2026 (ADR-004). The group also records the payment allocation per seller order (`payment_allocation`: `order_id`, `amount`), so refunds and payouts stay per seller.
- **Rules in force at order time** (PRD §5, decided 13 Dec 2026): when an order is placed, each seller order gets an **`order_terms`** record (prefix `oterm`, link 1–1 to the order): `fee_rule_id`, `commission_percent`, `fixed_fee`, `fee_gst_percent`, `delivery_zone`, `weight_slab`, `delivery_charge`, `return_window_days`, `cod` (boolean), `shopper_terms_version`, `seller_agreement_version`. Written once, never updated; payouts, refunds, returns and claims read it, not current settings. Policy texts live in **`policy_version`** (prefix `pver`): `type` (`shopper_terms`, `privacy`, `returns`, `shipping`, `seller_agreement`), `version`, `effective_from`, `content_hash`, `file_key`; a change is a new row.
- **Built (#44): module `order_care`** (`src/modules/order-care`). **`package_cancellation`** (prefix `pcan`): `order_id` (the seller order), `order_group_id`, `customer_id` (null after erasure), `seller_id`, `status` (`requested`, `cancelled`, `rejected`), `stage` (`placed`, `packed`), `reason` (pick list code), `note`, `requested_by` (`shopper`, `admin`), `actor_id`, `decided_by`, `decided_at`, `decision_note` (shown to the shopper on a refused request). Partial unique index on `order_id` where status isn't `rejected`, so a package can't be cancelled or asked about twice. **`package_refund`** (prefix `prfd`): `order_id`, `order_group_id`, `customer_id`, `kind` (`cancellation`, `return`, `undelivered` #268), `source_id` (unique with `kind`: one refund per cancellation, return or undelivered shipment), `method` (`original`, `upi`), `amount` (rupees), `breakdown` (JSON, #267: the case, items, delivery, and what came off for the courier back and the payment charge), `currency_code`, `payment_id` (the Medusa payment on the checkout order), `status` (`pending`, `processing`, `refunded`, `failed`, `pending_payout`; lifecycles §7), `medusa_refund_id`, `provider_refund_id`, `provider_checked_at`, `rounds` (EC-297), `upi_encrypted`, `upi_last4`, `payout_reference`, `attempts`, `error`, `refunded_at`. The row is written before the refund is asked for; its id (with `rounds` once above 0) is the idempotency key at Medusa's payment module and the Razorpay refund `receipt`. Indexes on `order_group_id`, `customer_id`, `(status, created_at)` / `(status, updated_at)`. In the data download (`cancellations`, `refunds`); erasure waits while a request or refund is open, then keeps the rows without the customer id, the shopper's note and actor id, and the encrypted UPI ID.
- **Built (#91): module `package_tracking`** (`src/modules/package-tracking`). **`package_shipment`** (prefix `pship`): `order_id` (the seller order, unique), `seller_id`, `provider` (`manual`, `self_ship`, `shiprocket`), `courier_name`, `awb`, `tracking_url` (https), `package_status` (lifecycles §2), `fulfillment_id` (the Medusa fulfilment kept in step), `shipped_at`, `out_for_delivery_at`, `delivered_at`, `failed_at`, `rto_at`, `rto_delivered_at`, `lost_at`, `attempts`, `ndr_reason`, `last_event_at`, `booking_cancelled_at` (the booked courier was cancelled before pickup, EC-309), `attention` (why our team must look at it, EC-309; indexed). Indexes on `seller_id`, `package_status`, `(provider, awb)`. **`shipment_event`** (prefix `shev`, belongs to `package_shipment`): `order_id`, `provider`, `awb`, `event` (normalised, lifecycles §3), `raw_code` (the provider's own code), `status_before`, `status_after`, `ndr_reason`, `note` (team only), `occurred_at`, `actor_type` (`admin`, `provider`, `seller`), `actor_id`, `idempotency_key` (unique: provider + AWB + event + time). Read-only link `order.package_shipment` (by `order_id`), so order queries read the package status in the same query.
- **Built (#115): `package_packing`** (prefix `ppack`, same module): `order_id` (the seller order, unique), `seller_id` (indexed), `method` (`platform` or `self_ship`), `weight_g`, `length_cm`, `width_cm`, `height_cm`, `chargeable_g` (higher of actual and volumetric, by the brand's divisor when packed), `packed_at`, `packed_by` (seller user). Corrected in place until it ships.
- **Built (#113): order acceptance.** `order_care` also holds **`package_acceptance`** (prefix `pacc`): `order_id` (the seller order, unique), `seller_id`, `accepted_at`, `accepted_by` (seller user); read-only link from `order`. `order_terms.accept_by` (nullable, indexed) is when the seller must have accepted. `package_cancellation.requested_by` also takes `seller` and `system`.
- **Built (#90): module `invoicing`** (`src/modules/invoicing`). **`invoice`** (prefix `inv`): `seller_id`, `order_id` (the seller order, unique), `order_group_id`, `number` (unique per seller), `financial_year` (`2627`), `sequence`, `invoice_date` (IST), `issued_at`, `place_of_supply`, `currency_code`, `taxable_value`, `tax_total`, `total`, `content` (everything printed, JSON; the seller's GSTIN encrypted), `file_key` (encrypted PDF in private storage). **`credit_note`** (prefix `crn`): `invoice_id`, `seller_id`, `order_id`, `number`, `financial_year`, `sequence`, `note_date`, `issued_at`, `reason`, `source_id` (unique when set), amounts, `content`, `file_key`. Both frozen by the trigger `sbm_frozen_document` (no update but the first `file_key`, no delete). **`invoice_series`** (prefix `iser`): `seller_id`, `financial_year`, `doc_type` (`invoice`, `credit_note`), `prefix`, `last_number`; unique on the three keys. **`invoice_prefix`** (prefix `ipfx`): `seller_id` and `prefix` (state code + 2, e.g. `KL01`), both unique. Read-only link `order.invoice` (by `order_id`).
- **Built (#271): `refusal_charge`** in module `order_care` (prefix `rfch`): what a refused cash on delivery package cost in couriers. `order_id` (unique), `order_number`, `seller_id`, `customer_id` (null after erasure), `amount`, `seller_share` (what the seller bears until it is paid), `status` (`not_charged`, `owed`, `paid`, `waived`; lifecycles §4.1), `paid_order_group_id`, `paid_at`, `seller_credited`, `waived_by`, `note`. Moves go through `moveRefusalCharge`, which locks the row. In the data download (`refused_orders`).
- **`cod-rules`** (board #89): `cod_rule` (prefix `codr`): `scope` (`product`, `category`, `seller`, `pincode`), `scope_id`, `allowed` (boolean), `max_order_value`. `customer_risk` (prefix `crisk`): `customer_id` (unique), `score`, `delivered_count`, `refused_cod_count`, `return_rate`, `updated_at`.
- **PIN-code rules (#117) have no table of their own:** the lists our team sets are in `brand_config.shipping_rules`; RTO rates and couriers that refuse doorstep delivery are worked out from `package_shipment` and `shipment_event` when asked.

### 5.3 Returns and support

**Built (#45), module `order_care`:** **`package_return`** (model `ReturnRequest`, prefix `rreq`): `order_id` (seller order), `order_group_id`, `customer_id` (null after erasure), `seller_id`, `medusa_return_id`, `status` (lifecycles §6), `pickup_address` (JSON snapshot; removed on erasure), `refund_method` (`original`, `upi`), `upi_encrypted` (AES-256-GCM, ADR-005 key), `upi_last4`, `risk_level` (`low`, `medium`, `high`) and `risk_reasons` at request time, `decision_note`, `history` (append-only `[{status, at, by}]`), and for seller review and appeals (#127) `reply_by`, `seller_decision` (`approved`, `rejected`), `seller_note`, `seller_decided_at`, `appeal_note` (removed on erasure), `appealed_at`. Indexes `order_id`, `(customer_id, created_at)`, `(seller_id, status, created_at)`, `(status, created_at)`, `risk_level`. **`package_return_item`** (prefix `ritem`): `return_request`, `line_item_id`, `quantity`, `reason`, `note`, `amount` (what the shopper paid for those units). **`package_return_photo`** (prefix `rpho`): `customer_id`, `return_item_id`, `return_request_id`, `file_key` (private storage, encrypted), `mime_type` (`image/webp`), `size_bytes`, `sha256`; unattached ones are deleted after a day (job `clean-return-photos`; the file first, then the row, so a file that can't be deleted keeps its row for the next run; erasure does the same and fails until every file is gone). Tables are prefixed `package_` because Medusa's order module already has `return_item`. The return-abuse score is worked out on read from order history (`src/lib/order-care/risk.ts`), not stored; the planned `return_flag` / `customer_risk` tables below aren't needed for v1.

**`returns-risk`** (board #45, #128): `return_flag` (prefix `rflag`): `customer_id`, `reason`, `score`, `created_by`. `tag_code` (prefix `tag`): `code` (unique), `order_line_item_id`, `issued_at`, `returned_code_matched` (boolean, nullable). Medusa's own return and claim models hold the return itself.

**`support`** (built in #47, #185, #186; `src/modules/support`): **`support_ticket`** (prefix `tkt`): `display_id` (serial; shown as `GRV-1001` for a grievance, `T-1001` for a problem, never used for a lookup without the owner check), `type` (`grievance`, `problem`), `status` (`new`, `acknowledged`, `waiting`, `resolved`, `escalated`; lifecycles §12), `resolved_by` (`team`, `shopper`), `reopened_count`, `escalated_to_id` / `escalated_from_id` (problem ↔ grievance), `last_message_at`, `sales_channel_id` (brand: its grievance officer and emails), `customer_id` (null for a guest grievance or after erasure), `contact_name`, `contact_email`, `contact_phone`, `reply_via` (`sms`, `whatsapp`, `email`), `topic` (problems: `delivery`, `damaged_or_wrong`, `return_or_refund`, `payment`, `account`, `other`), `order_id` (the checkout order, owner-checked when filed), `order_number` (SBM-1001 snapshot), `package_order_id` (seller order in that group), `line_item_id` (item in that package), `description` (plain text), `acknowledge_by` (+48 h), `resolve_by` (+1 calendar month), `ack_sent_at`, `acknowledged_at`, `resolved_at`, `resolution_note`, `admin_note`. Indexes: `(type, status, created_at)`, `(customer_id, status)`, `contact_email`, `sales_channel_id`. **`support_ticket_attachment`** (prefix `tkat`): `ticket`, `file_key` (generated, private storage, AES-256-GCM encrypted), `message_id` (the reply it came with, or null), `mime_type` (always `image/webp` after re-encoding), `size_bytes`, `sha256`. **`support_ticket_message`** (prefix `tmsg`, #186): `ticket`, `author_type` (`shopper`, `team`), `author_id`, `body` (plain text); index `(ticket_id, created_at)`. Thread workflows in `src/workflows/support-thread.ts` (reply, shopper solve / reopen, escalate; each with compensation; event `sbm.support_ticket.replied`, whose subscriber sends `shopper-ticket-reply` to the confirmed email only, never the reply text). Shopper API `/store/v1/tickets[/:id[/messages|/solve|/reopen|/escalate]]`, always by id and customer id; reopen window `SUPPORT_RULES.reopen_days` = 7. Workflows in `src/workflows/support-ticket.ts` (create: photos checked → ticket → photos stored → event `sbm.support_ticket.created`; update: status move with compensation). The subscriber `support-ticket-created` emails the grievance acknowledgement (`lib/notifications/support.ts`, template `shopper-grievance-received`). In the shopper's data download (`support_tickets`); account erasure keeps the record but removes the account link, contact details, the text and the photos. Erasure also blanks the thread (both sides, as our replies can quote the shopper). The shopper can't download their own photos yet (only the count shows). Seller brought in (#93): `seller_id` (the seller of the ticket's package), `seller_asked_at`, `seller_answer` and `seller_answered_at` as our team recorded them (index on `seller_id`); `POST /admin/v1/tickets/:id/seller` and `.../seller/answer` (optionally passed to the shopper as our reply). Sellers don't see tickets yet; their Seller Centre screen comes later.

---

## 6. Seller S3–S5: fees, payouts and health

**`commission`** (board #119, built): `fee_version` (prefix `feev`): `effective_from` (unique), `rules` (JSON: `base` price bands and `categories` with their own bands; each band `up_to`, `percent`, `fixed_fee`), `note`, `created_by`. One row is the whole fee table, so a change is one new row and never an edit; a planned version can be removed until it starts. No row yet means the launch fees (15% + ₹20 since 27 Dec 2026, no price bands) in `src/lib/fees.ts`. The closest category with its own fees wins, then its parents, then `base`; the band goes by what the shopper paid for one unit. A package has one fixed fee, the highest among its items. GST on fees (18%) is a constant, as tax follows the law. Orders freeze `fee_rule` (the version), `fixed_fee` and `fee_lines` (`line_item_id`, `percent`) in `order_terms`; `commission_percent` there is the rounded average, exact only for orders from before `fee_lines`. Fees come off the payout after the return window. Delivery slabs (D4) are versioned the same way in the brand's shipping rules.

**`money_rule_version`** (#266, prefix `monv`): the other money rules, versioned like `fee_version`: `effective_from` (unique), `rules` (JSON, `MoneyRules` in `src/lib/money-rules.ts`: `discounts` with `platform_share_percent`, `max_percent`, `influencer_min_cart_value`; `cases`, who pays in each case of lifecycles §4.1, and `costs`, the courier back and the payment charge, #267; `refusals.charge_next_order`, #271, off to start), `note`, `created_by`. No row yet means the starting rules in that file (`demo-2026-12`). Orders freeze `money_rule` (the version), `money_rules` (a full copy), `discount_lines` (`line_item_id`, `platform`, `seller` in ₹), `platform_discount`, `seller_discount` and `platform_delivery_discount` in `order_terms`; all null on older orders. Our part of a coupon is our cost: `withOurDiscount` in `src/lib/fees.ts` adds it back to the price before fees, TCS and payout are worked out.

**`payout`** (board #121, built; `src/modules/payout`, `src/lib/payouts/`)

| Entity | Prefix | Key fields |
|---|---|---|
| `payout_ledger_entry` | `ple` | `seller_id`, `order_id` (null for a payout), `type` (`sale`, `delivery`, `commission`, `fixed_fee`, `gst_on_fees`, `tcs`, `refund`, `delivery_cost`, `return_courier`, `gateway`, `penalty`, `adjustment`, `payout`), `amount` (signed ₹, + is owed to the seller), `payout_id` (null until a payout takes it), and for adjustments `note`, `created_by`, `idempotency_key` (unique) |
| `payout_settlement` | `pset` | `order_id` (unique), `seller_id`, `outcome` (`delivered`, `undelivered`, `cancelled`), `net`, `settled_at`, `checked_at` |
| `payout` | `payo` | `seller_id`, `day` (India), `amount`, `orders`, `status` (lifecycles §9.1), `provider`, `bank_account_id`, `bank_last4`, `reference`, `note`, `paid_at`, `idempotency_key` (unique, seller and day) |

Amounts are never updated or deleted; corrections are new rows. A payout writes one `payout` row of minus its amount, so the rows with its `payout_id` add up to zero. `money_rules.payouts.days_after_delivery` (7) is frozen on the order like the other rules.

**`fee_document`** (#123, built; prefix `fdoc`): our GST invoice to a seller for one month's fees, or a credit note against one: `seller_id`, `type` (`invoice`, `credit_note`), `month`, `invoice_id`, `number` (unique; our own series per financial year, `SBMF/2627/00001` and `SBMFC/2627/00001`), `date`, totals, `content` (everything printed), `buyer_gstin_encrypted`, `created_by`, `idempotency_key` (unique). A trigger refuses any change or delete; the PDF is made from `content` on request.

**Profit or loss per order** (Irshad, 13 Dec 2026; Seller S4): **`platform_ledger_entry`** (prefix `pled`): `order_id`, `order_group_id`, `seller_id`, `type` (earnings: `commission`, `fixed_fee`, `delivery_charged`; costs: `gateway_fee`, `courier_cost`, `rto_cost`, `influencer_payout`, `refund_borne`, `claim_paid`, `discount_funded`, `packaging`), `amount` (signed, ₹), `source` (`order_terms`, `payment_provider`, `shipping_provider`, `admin`), `recorded_at`. Earnings come from the order's `order_terms`; costs from the payment and shipping providers' reports and from refunds, claims and influencer payouts. The order's profit or loss is the sum; it is **provisional** until the return window closes and **final** after. Admin report: per order and per order group, a loss-only filter, totals by seller, category and period. Append-only like the payout ledger. Index on `(order_id)`, `(recorded_at)`.

**`seller-health`** (board #129, #130): `seller_metric` (prefix `smet`): `seller_id`, `period`, `late_dispatch_rate`, `cancel_rate`, `valid_tracking_rate`, `order_defect_rate`. `seller_action` (prefix `sact`): `seller_id`, `level` (`warning`, `restricted`, `paused`), `reason`, `appeal_status`, `starts_at`, `ends_at`.

---

## 7. Sprint 6: `audit-log` (board #49, built)

**`audit_event`** (prefix `aud`)

| Field | Type | Notes |
|---|---|---|
| `id` | id | |
| `kind` | enum | `admin_action`, `price`, `refund` |
| `actor_type` | enum | `admin`, `seller`, `customer`, `system` (jobs and scripts) |
| `actor_id` | text, nullable | |
| `action` | text | `admin.sellers.verification.decision`, `price.changed` / `price.added` / `price.removed`, `refund.made` |
| `entity_type`, `entity_id` | text, nullable | What was changed: `variant`, `refund`, `sellers`… |
| `before`, `after` | json, nullable | Prices and refund amounts. Admin actions keep the request path, the names of the fields sent and short safe values (status, decision, amount), never free text, contact details or secrets. Shop categories, brand settings, a seller's cash on delivery and product curation also keep the switches and numbers that changed, old and new, under `changed` (`src/lib/audit/change.ts`) |
| `ip`, `user_agent` | text, nullable | Team and sellers only, never shoppers |
| `dedupe_key` | text, unique, nullable | An event delivered twice is kept once |
| `occurred_at` | dateTime | |

**`audit_price`** (prefix `audp`): `price_set_id`, `price_id`, `slot` (currency, price list, quantities, rules), `value`, `seen_at`. The prices last seen: Medusa deletes the old price before a subscriber hears of the change, so "before" comes from here.

Written by subscribers, never by the request handler directly. Append-only: a database trigger refuses updates and deletes of `audit_event`, and no route offers them. Nothing is purged yet; keep at least 180 days (CERT-In), longer for refunds and price changes.

---

## 7a. `price-history` (board #280, built)

**`price_period`** (prefix `pper`): one stretch of time a variant was on the shop at one price, sale prices included.

| Field | Type | Notes |
|---|---|---|
| `variant_id` | text | |
| `amount` | bigNumber | ₹, what the shopper paid |
| `on_sale` | boolean | An active public sale list made it lower |
| `prior_amount` | bigNumber, nullable | On sale only: the lowest price in the 30 days before the sale began, when higher than `amount`. The only old price the shop may show |
| `from_at`, `to_at` | dateTime | `to_at` empty: the price now (one per variant) |

Written by the `price-history` subscriber and a job every 5 minutes (sales that start or end by date). No row is open while the product is off the shop. Never purged: a price dispute needs it.

---

## 8. Open points

| Question | Decide in |
|---|---|
| ~~Order split per seller~~ | Decided 12 Dec 2026: one Medusa order per seller in an order group (ADR-004) |
| ~~Field-level encryption approach~~ | Decided 12 Dec 2026: app-level AES-256-GCM (ADR-005) |
| Customer profile extras: `metadata` vs own module | Sprint 3 |
| ~~Attribute values: own table vs product `metadata`~~ | Decided in #27: own table, linked to the product |

**`shopper_session`** (module `shopper_auth`, prefix `shs`; built in #206): one row per signed-in device: `auth_identity_id`, `customer_id`, `device` (a label such as "Chrome on Android"), `signed_in_at`, `last_seen_at` (at most every 5 minutes), `expires_at` (the token's). The row is deleted when the session ends. Indexes on `(auth_identity_id, signed_in_at)`, `customer_id`, `expires_at`.

**`shopper_email_code`** (module `shopper_auth`, prefix `shecode`; built in #34): `customer_id`, `email` (the address the code was sent to), `code_hash` (keyed), `expires_at`, `attempts`, `used_at`. Index on (`customer_id`, `created_at`). Erased with the account.
