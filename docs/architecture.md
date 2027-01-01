# Selected by Mike — Architecture

| | |
|---|---|
| **Sources** | Notion: *Multi-Brand Reusable Architecture*, *Zero-Cost Infrastructure Plan*, *Architecture Diagrams*, *Backend-First Sprint Plan*, *Seller Flow & Dashboard Notes* |
| **Related** | [PRD.md](./PRD.md), [app-flow.md](./app-flow.md) |
| **Last updated** | 8 Dec 2026 |

Decisions with lasting impact also get an ADR in [`docs/adr/`](./adr/) (ADR-001 Medusa, ADR-002 multi-brand via sales channels: board #23).

---

## 1. Principles

1. **One engine, many brands.** Selected by Mike is the first brand. Each brand is configuration: name, logo, colours, domain, homepage content, policies. It is not new code.
2. **Never hard-code product attributes.** Each category defines its own attribute set (fashion: size, colour, fabric; beauty: shade, volume, batch and expiry). This matters most for reuse.
3. **Ownership on every record.** Products, orders and customers carry their brand (sales channel). Products, orders, payouts and stock carry their **seller**, from day one.
4. **Every outside service sits behind an adapter**: payments, shipping, notifications, file storage and KYC. Use Medusa provider modules where they exist. Custom modules (approvals, fraud, commission) talk only to our own interfaces, never to vendor APIs.
5. **Zero-cost infrastructure without weaker security.** The domain is the only planned paid item. Free tiers are chosen so the perimeter stays strong.
6. **Works locally first.** Everything runs in Docker on a laptop before it goes to a server.

---

## 2. System overview

```mermaid
flowchart TB
  Shopper["Shopper (phone / desktop)"]
  Seller["Seller (phone / desktop)"]
  Admin["Mike and ops"]

  subgraph CF["Cloudflare (free)"]
    Edge["DNS · CDN · WAF · DDoS · Turnstile"]
    SF["Next.js storefront + Seller Centre\n(Workers / Pages)"]
    Access["Cloudflare Access\n(admin gate)"]
    Tunnel["Cloudflare Tunnel\n(no open inbound ports)"]
    R2["R2\nimages, documents, backups"]
  end

  subgraph VM["Oracle Cloud A1 VM (arm64, Docker)"]
    API["Medusa server\nStore API · Admin API · custom /v1 routes"]
    Worker["Medusa worker\njobs, events, subscribers"]
    PG[("PostgreSQL 17")]
    VK[("Valkey\ncache, events, locks")]
  end

  subgraph EXT["Providers (behind adapters)"]
    Pay["Payment providers"]
    Ship["Shipping providers"]
    Notify["Email · SMS · WhatsApp"]
    KYC["Seller verification (manual now, providers later)"]
  end

  Obs["Sentry · uptime monitor · audit trail"]

  Shopper --> Edge --> SF
  Seller --> Edge
  SF -->|publishable key| Tunnel
  Admin --> Access --> Tunnel
  Tunnel --> API
  API <--> PG
  API <--> VK
  Worker <--> PG
  Worker <--> VK
  API --> R2
  SF --> R2
  API <-->|payments + webhooks| Pay
  Worker <--> Ship
  Worker --> Notify
  API <--> KYC
  API -.-> Obs
  SF -.-> Obs
```

**Request path:** shopper → Cloudflare → storefront → Cloudflare Tunnel → Medusa → Postgres. Card data never touches us: the payment provider's hosted checkout handles it.

---

## 3. Components

### 3.1 Backend: Medusa 2.x (`petals/apps/backend`)

- **Version:** `@medusajs/medusa` 2.22.x on Node 22 (TypeScript), from the Medusa DTC starter.
- **Two processes from one codebase:** `server` (HTTP APIs and admin) and `worker` (background jobs, event subscribers, scheduled jobs). They are deployed as separate containers so they can scale apart.
- **APIs:**
  - `/store/*`: shopper API, scoped by the storefront's **publishable API key**.
  - `/admin/*`: admin API, used by the Medusa admin dashboard.
  - Custom routes are prefixed **`/v1`** from day one, e.g. `/store/v1/...` and `/admin/v1/...`. Built-in routes follow Medusa's own versioning.
  - Seller Centre routes live under `/seller/v1` with their own auth actor (`seller_user`). Every query is filtered by the signed-in user's seller (`getSellerContext()`).
- **Where code goes:** see `petals/AGENTS.md`. Business logic is in **workflows** (with compensation steps), data in **modules**, cross-module relations in **links**, and side effects in **subscribers** and **jobs**.

#### Custom modules (planned)

| Module | Holds | Sprint |
|---|---|---|
| `brand-config` | Per-brand settings: return window, shipping rules, notification templates, theme reference | 1 |
| `attribute-set` | Attribute definitions per category | 1 |
| `seller` | Seller, seller users, business and KYC details, status; linked to product, order, stock location and payout | 1, Seller S1 |
| `product-approval` | Listing status (draft → pending → live / sent back), reviews, price-change triggers | Seller S1 |
| `curation` | Mike's pick, "Why Mike picked it", pairs-well-with, size guide, lab report | 2 |
| `batch` | Batches per variant (number, mfg and expiry dates, lab report), FEFO allocation | Seller S2 |
| `wishlist` | Saved products per customer | 3 |
| `otp-auth` | Mobile + one-time-code auth provider, rate limits | 3 |
| `cod-rules` | Built as `src/lib/cod.ts` (#89): per-product/category/seller COD flags, fee and limit; the shopper risk score comes with #45 | 4 |
| `returns-risk` | Return-rate flags, tag codes, claims | 5, Seller S5 |
| `support` | Built (#47, #185): tickets (grievance or problem) with due dates, private photos, grievance acknowledgement email; replies and escalation with #93 | 5 |
| `shopper-messages` | Built (#92): message preferences (WhatsApp / SMS first, marketing opt-ins with consent times) and the sent-messages log (no text) | 5 |
| `commission` / `payout` | Fee rules, payout ledger, TCS, invoices, GSTR data | Seller S4 |
| `seller-health` | Metrics, warnings, restrictions, appeals | Seller S5 |
| `audit-log` | Admin actions, price changes, refunds (built) | 6 |
| `help-content` | Help tips, FAQs, announcements (multi-language ready) | Seller S2 |

Entity details: [backend-schema.md](backend-schema.md).

#### Providers (adapters)

| Concern | Provider now | Medusa extension point |
|---|---|---|
| Payments | Any gateway behind our payment interface; several can be active at once (e.g. Razorpay, Cashfree, PayU), chosen per region or method. COD is its own provider. Built (#41): **Razorpay** (`src/modules/payment-razorpay`, provider `pp_razorpay_razorpay`), our own provider over Razorpay's REST Orders API with `fetch` and a 10-second timeout (no vendor SDK or community plugin). Registered when `RAZORPAY_KEY_ID` is set (test keys `rzp_test_…` outside production); migration script `region-india-razorpay` offers it in India (later: `npx medusa exec ./src/scripts/enable-razorpay.ts`) | Payment module providers |
| Shipping | Any aggregator or courier behind our shipping interface; several at once (e.g. Shiprocket, NimbusPost, Delhivery), plus self-ship as a manual provider. Built (#91): `ShippingProvider` (`src/lib/shipping/provider.ts`: book a shipment, map the provider's codes to our normalised events) with the `manual` provider (our team types courier, AWB and tracking link in admin); package status and the event log in module `package_tracking`; Medusa's fulfilment and shipment are kept in step by the `record-shipment-event` workflow (lifecycles §3.1). Sellers choose and book a courier by price through Shiprocket (EC-309); tried against our own mock of its API only, never a real account | Fulfillment module providers (pricing) + our `ShippingProvider` (tracking) |
| Files | S3-compatible: MinIO locally, Cloudflare R2 in staging and production | File module provider (`@medusajs/file-s3`) |
| Email | Any email service behind our notification interface. Built (#106): SMTP provider (`src/modules/notification-smtp`), so any service with SMTP works; Mailpit catches mail locally (http://localhost:8025). Shopper order emails (#46, `src/subscribers/shopper-order-emails.ts`, `src/lib/notifications/shopper-orders.ts`, texts in `templates.ts`): order placed (our event `sbm.order_group.placed`, emitted once the checkout is grouped, so it has the order number and every package), shipped (`shipment.created`), delivered (`delivery.created`), cancelled (`order.canceled`), return requested and received; on the worker, only to the shopper's **confirmed** email (`customer.email`, #34; never the email typed at checkout), once per event (idempotency key per event and record), skipped when a step is marked no-notification. No confirmed email: nothing is sent until SMS/WhatsApp updates (#92) | Notification module providers |
| SMS / WhatsApp / OTP | Any SMS or WhatsApp service behind our notification interface; several at once with fallback (SMS needs DLT registration). Until a provider is added these channels are logged in development and fail visibly in production | Notification module providers |
| KYC | **Manual** provider at launch (admin marks checks verified); GSTIN/PAN lookup and penny-drop vendors plug in later | Custom module behind our own interface |
| Cache, events, locks | Valkey (Redis-compatible) | Built (#191): with `REDIS_URL` set, the Redis event bus, workflow engine and locking provider, plus Medusa sessions; our rate limits and login step-up counters (`src/lib/counter-store.ts`) are shared there too, with an in-memory fallback if Valkey is down. Tests use in-memory. The Caching module stays off until Medusa takes it out of its feature flag. Deployed: one `MEDUSA_WORKER_MODE=server` and one `worker` process |
| Tax (GST) | Our own `gst` provider (`src/modules/gst-tax`, registered as `tp_gst_india`): rate per product type with the ₹2,500 slab from the rate's metadata, CGST + SGST (UTGST in union territories without a legislature) or IGST by comparing the delivery state with the **seller's** state (#196, passed in by our `setTaxLineContext` hooks, `src/workflows/hooks/gst-origin.ts`); the delivery charge is split by each seller package's share. `GST_ORIGIN_STATE` is only the fallback for a seller with no state. Prices include GST | Tax module provider |

### 3.2 Storefront and Seller Centre: Next.js (`petals/apps/storefront`)

- **Next.js (App Router)** from the Medusa starter, React Server Components, Tailwind, and `@medusajs/js-sdk` for API calls. Data calls live in `src/lib/data/`, and feature UI in `src/modules/<feature>/`.
- Talks to the backend **only** through the Store API with the brand's publishable key. It never touches the database.
- **Theme per brand:** components read design tokens from a theme file (from the *Selected by Mike* design system). A new brand means a new theme, not new components.
- **Seller Centre** is planned as its own route group in this app (`/seller/...`), with its own layout and auth. If it grows apart from the storefront, it can move into `apps/seller` without backend changes.
- Breakpoints: 360, 393, 412, 690, 820, 1180, 1440 (fluid). See [frontend-guidelines.md](frontend-guidelines.md).

**Search and sharing (#59).** `src/lib/util/seo.ts` builds every public page's title, description, canonical address and share preview; the root layout adds "· Selected by Mike" to other titles. Account, order, bag, checkout and Seller Centre pages are `noindex` (except *Sell with us*). Schema.org data: organisation and site search (homepage), product or product group with the maker's own brand, the seller and the brand's return window (product page), breadcrumbs (category and product), questions (help centre). Anything unknown is left out, never guessed. `/sitemap.xml`, `/robots.txt` and `/llms.txt` are made on request. The backend job `search-notice` tells IndexNow about changed product pages (adapter `src/lib/search-notice`); it sends only with `INDEXNOW_KEY` and when `STOREFRONT_URL` is on a brand's own domain. Staging sets `SEARCH_INDEXING=off`.

### 3.3 Admin

- The **Medusa admin dashboard**, served by the backend at `/app`, extended with widgets and custom routes in `apps/backend/src/admin/` (seller verification queue, product review, curation fields, shipping rules, payouts, seller health).
- Protected by **Cloudflare Access** in staging and production, plus required in-app two-step sign-in (#37): Medusa's authenticator-app (TOTP) factor with recovery codes, issuer "Selected by Mike", secrets encrypted with `AUTH_MFA_ENCRYPTION_KEY`. `src/api/admin-mfa.ts` blocks the admin API (403) for team members without it, except the reads the admin needs to open Profile and set it up; a login that turned it on after signing in must sign in again (401). Always on outside development and tests (there, `ADMIN_MFA_REQUIRED=true` turns it on); without the key on a server, admin answers 503. Secret API keys and invite acceptance are not affected.

### 3.4 Data

| Store | Use | Local | Staging / production |
|---|---|---|---|
| PostgreSQL 17 | All commerce and custom-module data | Docker (`127.0.0.1:5433`) | Docker on the Oracle VM *(Neon/Supabase free tier is the fallback)* |
| Valkey 8 | Cache, event bus, workflow locks, sessions | Docker (`127.0.0.1:6379`) | Docker on the Oracle VM *(Upstash is the fallback)* |
| Object storage | Public: product images (WebP). Private (`PRIVATE_STORAGE_*`, contents encrypted, read only through admin routes): seller documents, invoices, lab report originals. Also DB backups | MinIO (`127.0.0.1:9100`, buckets `petals-media` public and `petals-private` private) | Cloudflare R2 |
| Product images | Built (#30): the File Module's `media` provider (`src/modules/file-media`) re-encodes every image (admin and Seller Centre uploads) to WebP with `sharp` (fitted to 2000×2500, metadata dropped, generated name, SVG refused) and stores it in the public bucket through S3 (`MEDIA_STORAGE_*`; MinIO locally, R2 later) or on local disk. CSV imports and exports pass through unchanged. The storefront sends each device a resized WebP copy (`next/image`, EC-261), made once and kept for a month; in production it only accepts photos from `NEXT_PUBLIC_MEDIA_HOSTNAME` | `@medusajs/file-s3` / `file-local` inside our provider |

Rules:
- Money is stored in the smallest unit using Medusa's pricing types, and the currency is INR.
- HSN code, GST rate and unit live on the product (variant), not on the order line. Issued invoices are frozen; corrections go through credit notes.
- **Seller fees (#119):** module `commission` keeps the fee table as versions (`fee_version`), published in admin and never edited. `src/lib/fees.ts` is the only place fees are worked out, in whole paise; the products table, the order page and later the payout and fee invoice all call it. `payoutFor` adds TCS (on the taxable value of the seller's own invoice, goods and delivery) and, when the seller ships, the delivery charge (#120). `writeOrderTerms` freezes the version and each item's rate when the order is placed.
- **Seller payouts (#121):** module `payout`. `settleOrder` (`src/lib/payouts/settlement.ts`) is the only place an order's ledger amounts are worked out, from its frozen terms, `feesFromTerms` and `settleCase`, so a kept order pays exactly the "You get" of the order page. The nightly `run-payouts` job settles orders in batches and pays each seller's balance; the settle and pay steps are transactions under a per-seller advisory lock, with a unique seller-and-day key, so a repeated run pays once. Payouts go through a `PayoutProvider` (`src/lib/payouts/provider.ts`); only `manual` (records) exists.
- **Fee invoices (#123):** `src/lib/fee-invoices`, documents in module `payout`. The nightly `issue-fee-invoices` job makes one GST invoice per seller for every ended month from the fees on their ledger, so invoice, statement and payout agree to the paisa. Fees given back in a later month are a credit note against the first month's invoice; admin can credit part of an invoice, which also adds the money to the ledger in the same transaction. Nothing is issued until `PLATFORM_GSTIN`, `PLATFORM_LEGAL_NAME` and `PLATFORM_ADDRESS` are set. For the CA (#126): the SAC (998599 is a placeholder), dating the invoice the 1st of the next month, invoicing fees in the month they are deducted rather than the month of sale, and whether courier costs and charges we pass on need GST too (they are on the statement, not on this invoice).
- **Order profit (#203):** `src/lib/order-profit` works out, when the admin page is opened, what each seller order or checkout earned or cost us, from the same `loadSettlements` and `settleOrder` figures the ledger uses. A test checks the lines always equal the money in less the money out. Courier, payment, packaging and running costs are the estimates in the order's own money rules (`costs`), until providers report real ones. A period can hold 2,000 seller orders; past that, store the figures of final orders. Not in it yet: influencer pay (#74) and the GST inside delivery charges and our own bills (CA, #126).
- **Money rules (#266):** the same module keeps `money_rule_version`: who pays for coupons, the most we pay and the minimum bag for influencer codes. Published in admin (`/app/money-rules`), never edited, and copied whole into `order_terms`, so a new rule never touches a placed order. `src/lib/money-rules.ts` reads them; `src/lib/discounts.ts` applies the coupon part. **Who pays (#267):** the same rules say who bears each cost when a package is cancelled, refused or returned (lifecycles §4.1); `settleCase` in `src/lib/who-pays.ts` is the one place that works it out, and it reads only the order's own copy. **Refused cash on delivery (#271):** `src/lib/order-care/refusals.ts`. The shipment event records the courier cost; `syncRefusalCharges` keeps the shopper's bag in step with what they owe, as a line without a product, when delivery is chosen and again before a payment starts (a changed total is shown first, never charged silently). The order split leaves that line on the checkout record, so no package, invoice or payout contains it, and marks it paid. The 15-minute `retry-package-refunds` job records missed refusals and credits sellers.
- **Pack and ship (#115):** the seller records the closed box and who ships it (`package_packing`, workflow `pack-package` under the bag's lock); the charged weight is the higher of actual and L × W × H ÷ the brand's `volumetric_divisor`. `self_ship` is a shipping provider like `manual`: courier and tracking number required, https link optional. Sellers can only move their own packed self-ship order to shipped; our team moves the later steps for now. Cash on delivery ships only with our courier, so no seller's courier holds the cash. `GET /seller/v1/orders/:id/documents` renders the label and invoice on request; the label isn't stored. The shopper's address reaches the seller only between packing and delivery. What a seller types about their own courier never goes into messages sent in our name (phishing); the shopper sees the link, with its host, on the order page only.
- **GSTR-1 sales reports (#124, built 26 Dec 2026):** `src/lib/gst-reports`: worked out on request from the seller's own frozen invoices and credit notes, so a past month never changes and nothing is stored twice. Tables 4A, 5 (inter-state, no GSTIN, over ₹1 lakh), 7 (net of credits), 8, 9B, 12 (B2B and B2C), 13 and 14(a), plus every line. A credit note goes to the table of the invoice it corrects. The report checks to the paisa that table 12 equals the sales tables. One CSV per table with the GST offline tool's column names; shoppers without a GSTIN are never named. Our own GSTIN comes from `PLATFORM_GSTIN` (blank until #3). The rules (`GSTR1_RULES`: ₹1 lakh limit, unit codes) wait for the CA review (#126).
- **GST invoices (#90, built 25 Dec 2026):** one tax invoice per package (seller order) **in the seller's name** (the seller is the supplier; "Sold by [seller] via Selected by Mike"), issued when the seller prints it for the box (#115) or at the latest when the package ships (subscriber `package-invoice` on `sbm.package.shipment_event`; job `issue-missing-invoices` every 15 minutes as a safety net; admin **Issue invoice now**). Module `invoicing`: each seller has its own gap-free series per Indian financial year (April to March, India time), e.g. `KL01/2627/00001` (at most 16 characters, GST rule 46), credit notes in their own series (`KL01C/2627/00001`). The number is taken and the document saved in one database transaction (an upsert locks the series row), so parallel issues never share or skip a number. Content: seller legal name, registered address and GSTIN (kept encrypted, ADR-005), buyer name and billing address with the GSTIN given at checkout (#175), ship-to, place of supply, HSN per line, taxable value and CGST + SGST/UTGST or IGST from the tax lines already on the seller order (#196), the delivery charge line (SAC 996812), totals. PDF made on the server with PDFKit 0.17 (0.18+ moved to ESM-only dependencies that Jest can't load), encrypted into **private storage**, downloadable only by the order's shopper (`GET /store/v1/orders/:id/packages/:packageId/invoice`) and admin. Frozen: a database trigger refuses any update (except saving the PDF key once) or delete. Credit notes: `issueCreditNote` (whole invoice or lines and quantities, never more than is left, once per source such as a return). A packed package cancelled after its invoice was printed is credited in full automatically (`cancel-package`; the same 15-minute job retries). **The format lives in one file, `src/lib/invoicing/format.ts` (numbers, financial year, printed wording, delivery SAC), and is a placeholder until the CA review (#126)**. Built-in PDF fonts print Latin text only; names in Indian scripts print as "?" until a Unicode font is embedded.
- Seller documents and bank details go in a **private** bucket or encrypted columns, readable by the onboarding role only.
- Daily encrypted database backups go to R2, and every one is restored into a scratch database as a check: [backups.md](backups.md) (scripts built in #51; the daily schedule starts with the server).

---

## 4. Multi-brand and multi-seller

```mermaid
flowchart LR
  subgraph Storefronts
    SBM["selectedbymike.in\nkey → SBM sales channel"]
    B2["Future brand\nkey → its sales channel"]
  end
  subgraph Engine["One Medusa backend · one database · one admin"]
    SC["Sales channels"]
    Cfg["brand-config"]
    Sel["sellers"]
    Core["catalogue · cart · orders · returns"]
  end
  SBM --> SC
  B2 --> SC
  SC --> Core
  Core <--> Cfg
  Core <--> Sel
```

- **Brand** = sales channel + publishable API key + `brand-config` record + storefront theme and domain. The key tells the backend which brand a request belongs to.
- **Seller** = a `seller` record linked to its products, stock locations, orders and payouts. A seller user sees only their own data. This check is enforced in the API layer and tested.
- **One checkout, one order per seller (ADR-004).** A cart with items from several sellers becomes one **order group** (the order number and single payment the shopper sees) holding one Medusa order per seller. Each seller order has its own status, shipping charge, tracking, invoice, refunds and return flow.
- **Trade-off:** shared infrastructure means one outage hits every brand. A brand that outgrows it can move to its own server running the same code.

---

## 5. Key flows (technical)

| Flow | How |
|---|---|
| **Shopper sign-in** | `otp-auth` provider: send code through the OTP channel interface (SMS, WhatsApp or both, with fallback) → verify → Medusa auth identity linked to the customer by mobile number. Resend timer, 3 wrong tries → 15-minute lock, short-lived tokens. Limits (#36): per number 5 codes an hour and 10 a day (so at most 30 guesses a day); per visitor (internet address) 60 codes an hour and 300 a day, because mobile networks and offices put many shoppers behind one address, and 60 finished sign-ups an hour; all numbers together `OTP_MAX_SENDS_PER_HOUR` (default 300, an SMS spend cap; past it, for the rest of the hour, only numbers with an account get codes, new numbers go through the same steps and reply without a text so the pause can't reveal who has an account, and an error is logged). A code the sender fails to deliver is cleared. The real SMS/WhatsApp sender should hand the text to a background job, so reply time doesn't differ between texted and paused numbers, and must pass the code to the vendor through a path that is never persisted: never Medusa's notification `data` (the #92 order-update channels store their text there, so codes must not use them) and never a log line. Turnstile on send. Sessions (#166): each shopper login keeps a `session_version` in its auth identity `app_metadata` (not writable by shoppers); our tokens carry it, `requireCurrentSession` refuses older tokens on every `/store` request and on `/auth/token/refresh`, and "sign out on my other devices" (`POST /store/v1/account/sessions/end-others`) raises it and returns a fresh token for this device. Storefront: the HTTP-only `_medusa_jwt` cookie lasts 30 minutes and is renewed on each page GET (idle sign-out); a `_sbm_session` marker cookie (7 days) lets the account show "session expired" rather than a plain sign-in; a deliberate sign-out clears both. |
| **Checkout and payment** | Cart grouped by seller → one calculated "Standard delivery" option charging the sum of each seller package's charge (#40, ADR-006) → payment session with the chosen payment provider → provider webhook (signature checked, idempotent) → `completeCartWorkflow` creates the order → order events trigger notifications. COD goes through the COD rules before it is offered (#89, `src/lib/cod.ts`; below). Right after, `order.placed` groups the order and splits it into one order per seller (#209, ADR-007; subscriber `order-placed-group`, safety-net job `split-ungrouped-orders`). |
- **No unpaid orders (#176):** Medusa's manual provider (`pp_system_default`, listed in the India region) completes orders without money. `src/api/payment-guard.ts` refuses manual payment sessions and completing a bag with one unless `MANUAL_PAYMENTS=true`, or it is unset outside production.
| **Product approval** | Seller creates or edits a product → status `pending` (not in the sales channel) → Mike approves → product published to the channel. A price change over 30% sets it back to `pending`. |
| **Batch stock** | Variant stock = sum of live batches. Allocation is first-expiry-first-out. A daily job takes batches under 6 months' shelf life off sale. |
| **Seller payout** | Order delivered → return window passes → ledger entry (sale − fees − TCS) → weekly payout run → monthly fee invoice and GST reports on the 1st. |

---

## 6. Environments

| | Local | Staging (Sprint 7) | Production (pre-launch) |
|---|---|---|---|
| Where | Laptop, `docker compose up` + `npm run dev` | Oracle A1 VM (Mumbai or Hyderabad), arm64 Docker | A second A1 VM: staging runs merged code by itself, so it must not reach production's data ([deploy.md](deploy.md)) |
| Storefront | `localhost:8000` | Docker on the VM, behind Cloudflare Tunnel | Docker on its VM, live domain |
| Backend | `localhost:9000` | Behind Cloudflare Tunnel | Behind Cloudflare Tunnel |
| Admin | `localhost:9000/app` | Cloudflare Access + 2FA | Cloudflare Access + 2FA |
| Payments | Providers in test mode | Providers in test mode | Providers live |
| Files | MinIO | R2 (staging bucket) | R2 |

**Deploy (#55):** merging to `develop` deploys to staging; a tagged release is deployed to production by hand. The server fetches and builds the commit itself, backs up the database, migrates, starts the release, runs smoke tests and puts the previous release back if they fail: [deploy.md](deploy.md). No self-hosted GitHub runner: the repository is public, so a stranger's pull request could run code on it.

---

## 7. Security

- **Perimeter:** Cloudflare WAF and DDoS protection; Turnstile on public forms (sign-in, newsletter, request a product, seller sign-up); the VM has **no open inbound ports** (Tunnel only); admin behind Access.
- **VM:** SSH keys only, firewall, automatic security updates, containers run as non-root.
- **App:** strict CORS per environment, security headers, validation on every custom route (Zod via Medusa middlewares), rate limiting on auth and OTP routes (#36: every POST under `/auth` 100 per 15 minutes per visitor; admin and seller login per visitor and per visitor + email; reset-password emails 5 an hour per visitor and 3 per account (per account type); two-step and verification codes 10 per 15 minutes per visitor and per login; IPv6 counted by /64; counters shared in Valkey), short-lived tokens, ownership checks for customer and seller data.
- **Security headers (#50):** the backend sets them on every answer, admin files and errors included (`src/lib/http-security.ts`; Medusa's own are switched off in `medusa-config.ts`): API answers may load nothing and never be framed, the built admin loads only its own files. The storefront's come from `src/lib/security/headers.js`. Shop pages are cached, so they can't carry a per-request nonce: inline scripts are allowed there, but scripts, frames and forms only from us, Turnstile and Razorpay. Seller Centre pages render per request and run only scripts with that request's nonce (`src/middleware.ts`). A new outside script, frame or image address must be added there.
- **Start-up check (#50):** outside development and tests the backend refuses to start with a weak, default or shared `JWT_SECRET`/`COOKIE_SECRET`, or with `*`, a pattern, plain http or Medusa's documentation site in `STORE_CORS`, `ADMIN_CORS` or `AUTH_CORS`.
- **Secrets:** never in the repo (gitleaks runs in CI). `.env` files locally; Infisical or Doppler for servers.
- **Incidents (#52):** follow the *Incident playbook* page in Notion (E-Commerce Project). CERT-In must be told within 6 hours of noticing. Changing `JWT_SECRET` signs everyone out; never change `SELLER_DATA_KEY` or `AUTH_MFA_ENCRYPTION_KEY` without re-encrypting.
- **Supply chain:** Dependabot, OSV-Scanner on every PR, lockfile committed.
- **Audit (#49):** admin actions, price changes and refunds are logged to the append-only `audit_event` table by subscribers. Medusa's price and refund events don't say who acted, so `src/lib/audit/context.ts` stamps the signed-in person, and the prices as that request left them, on those events while a request runs; events from jobs count as "system". A daily job (`audit-catch-up`) adds price changes and refunds whose event was lost. A new way of refunding outside Medusa's payments must call `announceRefund`.
- **Old price on sales (#280):** E-Commerce Rules 4(13): the crossed-out price must be the lowest price of the 30 days before the sale. `price_period` keeps every price a variant was sold at; the rule is in `src/lib/price-periods.ts`. Never show Medusa's `original_amount` or the seller's regular price as an old price. A product with no earlier price, or one that was as low within those 30 days, shows its sale price alone and isn't listed under "On sale". History starts the day this is deployed. Coupon codes are not covered: question for the lawyer.
- **Email verification (#34):** model `shopper_email_code` (module `shopper_auth`): a 6-digit code to the address the shopper added, bound to it, keyed hash only, blanked in the notification log; 10 minutes, 5 tries, one a minute, 5 an hour, 10 wrong a day (workflows `send-/verify-shopper-email-code`, tries counted under an advisory lock). On success the address becomes `customer.email`, unless another account uses it (checked only then, so no lookup oracle). Only a confirmed email links newsletter and product requests to the account (#39). Codes are erased with the account.
- **Wishlist (#86):** module `wishlist` (`wishlist_item`: customer_id, product_id; unique per shopper and product among live rows). `/store/v1/wishlist` (GET cards newest first, POST save, DELETE `/:product_id`, GET `/ids`), signed-in shopper only, own items only, up to 200. Cards come from the store listing query restricted to the saved ids, so only products still on sale in that store show. Saved by product, not size. Included in the data download and erased with the account.
- **Delivery check and charges (#87, PRD §5 Delivery, ADR-006):** `src/lib/delivery/`. The zone comes from the seller's pickup PIN code (seller address of type `pickup`; else the brand's `fallback_origin_pincode`) and the delivery PIN code: **special** into or out of North-East (78, 79), J&K and Ladakh (18, 19), Sikkim (737), Andaman & Nicobar (744) and Lakshadweep (68255); **local** for the same first 3 digits; **regional** for the same India Post circle (first 2 digits grouped, about the state); else **national**. Package weight is per item the higher of actual (variant `weight`, grams; else `default_item_weight_g`) and volumetric (L × W × H cm ÷ 5,000); sellers enter both per variant in the add-product form, the products table or the bulk CSV (`src/lib/package-size.ts`, #207), and live variants without them are flagged on their dashboard. It is charged per slab: first slab + extra slabs at the zone's rates. Arrival = the seller's dispatch day (see Dispatch deadlines) + zone transit days, Monday to Saturday except platform holidays, India time. Rules live in `brand_config.shipping_rules` (Zod schema `ShippingRules`, checked in full on save; admin **Settings → Brands → Delivery charges**; placeholder rates seeded by migration script `sbm-delivery-rules`). Code asks a `DeliveryProvider` (`manual` reads these rules); courier providers plug in behind the same interface (ADR-003). `GET /store/v1/products/:id/delivery?pincode=` answers the product page.
- **Dispatch deadlines and vacation (#116):** `src/lib/dispatch.ts`. An order counts from the day it is placed if that is a seller working day and before their cut-off, otherwise from the next working day; add the packing days (the slower of the product's ships-in days and the seller's packing time; 3 when neither is set) in working days, due 18:00 India time. The seller's own holidays and the brand's platform holidays (`brand_config.dispatch_rules`, admin **Settings → Brands → Holidays**) are not working days. The deadline is frozen on `order_terms.dispatch_by`, so later changes to settings don't move it. Vacation (`seller.vacation_from` to `vacation_until`, the first day back) is worked out from the dates, with no job: products leave the listing, search in the shop, wishlist and pairings, and can't be added to a bag or paid for (delivery reason `seller_away`). Vacation doesn't extend deadlines of orders already placed, and an order already paid still goes through.
- **PIN-code rules (#117):** `src/lib/shipping/pincode-rules.ts`. Checkout: `codEligibility` refuses cash on delivery at a PIN code or prefix on the brand's list (reason `pincode`). Booking: a courier our team books is checked against the brand's `avoid_couriers` and against couriers with 2 or more parcels in 90 days they wouldn't take to the door (delivery failure reason `courier_refused`); it is refused unless the team confirms the parcel is already with it. A seller's own courier isn't checked. RTO rates per PIN code are live queries over 90 days, so marks fade by themselves; a high rate is only flagged, and a person turns cash on delivery off. Limits are in `PINCODE_RULES`.
- **Order queue (#113):** `src/lib/seller-orders.ts` lists a seller's packages by tab in one SQL query (the tab rule mirrors `packageState`) and gives them only the shopper's first name, city and pincode. Accepting (`accept-package`) and every cancellation (`cancel-package`) take the bag's lock. The `cancel-unaccepted-orders` job runs every 5 minutes on the worker, up to 100 orders a run. `seller-order-notifications` tells sellers about new orders and about ones cancelled by someone else.
- **Delivery charge in the bag (#40, #88 backend, ADR-006):** "Standard delivery" is a **calculated** shipping option on our fulfillment provider `sbm-delivery_sbm` (`src/modules/delivery-fulfillment`; Medusa's `manual` provider stays registered), created by migration script `sbm-delivery-option`, which also removes the flat ₹99 placeholder. Its price is the sum of one charge per seller package (`src/lib/delivery/cart.ts`: cart lines grouped by the product's seller, the package ships when its slowest item is ready). The quote is built on the server in the `setCalculatedShippingPricingContext` hooks (`src/workflows/hooks/delivery-pricing.ts`) from the cart's own lines, so the shipping method's `data` and anything else the shopper sends are ignored. No Indian address or an undeliverable package = no price: Medusa refuses the option and drops the method on the next cart refresh. Adding or changing items or the address reprices it. `GET /store/v1/carts/:id/delivery` returns the per-seller breakdown. Products need a shipping profile to be offered delivery: new products without one are linked to the default profile in the product-seller hook; migration script `products-shipping-profile-backfill` links existing ones.
- **Shopper sessions (#166, #206):** a shopper's token names its `shopper_session` row and works only while that row exists; signing out deletes it. Sign-in keeps at most `brand_config.max_shopper_sessions` rows per login (one transaction, one sign-in at a time per login). "Sign out everywhere" also raises the login's `session_version`, which covers tokens without a row and Seller Centre. Medusa's `/auth/token/refresh` is closed to shoppers: it would make a token without a session. Only a device label is stored, no IP address or browser string; `shopper-session-purge` deletes run-out rows daily.
- **Bags (#79):** carts live on the server. A signed-in shopper has one account bag per store, the same on every device: `POST /store/v1/carts/mine` (`src/lib/shopper-cart.ts`) returns it, taking in the device's guest bag first (its items move into the account bag within the limits, or it becomes the account bag via Medusa's transfer when there is none; another account's bag is ignored; one claim at a time per shopper, under a lock). The storefront calls it at sign-in and whenever a signed-in visitor has no bag cookie; sign-out drops the cookie and the account bag stays. Limits on Medusa's cart routes (`cartLimits`): at most 10 of one item and 30 different items. Bags never reserve stock; Medusa reserves at order placement. Not built yet: a cap on active sessions per account (needs per-session records; follow-up card).
- **Repeat accounts (#130):** `src/lib/seller-repeat.ts` compares an application with every suspended seller and every rejected applicant (EC-260) on PAN and GSTIN (refused at sign-up already; the try is kept), bank account (same bank and number), phone (last 10 digits), email (same inbox; a customer care phone or email the seller has since replaced still counts, EC-305) and browser (`_sbm_seller_device`, a random id, stored hashed). It is worked out when an admin opens the queue or the application (`repeat_account`), so later suspensions count. It only flags: nothing is refused because of it and the applicant isn't told. Shown in admin → Seller applications.
- **Seller return review (#127):** `src/lib/order-care/seller-returns.ts` reads the seller's own returns (404 for anyone else's) and `return-moves.ts` makes the moves, each under the `return:<id>` lock. `firstReturnStatus` decides who looks first. The `escalate-unanswered-returns` job runs every 5 minutes on the worker, up to 100 returns a run. Photos are decrypted per request and never cached.
- **Seller settings changes (#131):** `src/lib/seller-changes.ts` (reads, input rules, closing blockers) and `src/workflows/seller-change.ts` (request, decide, pickup address), each under the `seller-change:<seller id>` lock. Money, pickup address and account actions ask for the password again (`confirmSellerPassword`). Changing or resetting the password ends every other session of that login (`session_version`, as for shoppers). Payouts have no ledger yet, so closing waits for our team to confirm they are settled.
- **Seller performance (#129):** module `seller_health`; `src/lib/seller-health/` has the rules (pure), one grouped query per number and the views; `src/workflows/seller-health.ts` moves a step under the same `seller-change:<seller id>` lock. The order defect rate counts returns for a damaged, wrong or not-as-shown item; ratings, disputes and chargebacks join it when they exist. Paused, suspended and closed sellers are treated like a vacation with no end (`NOT_SELLING` in `src/lib/dispatch.ts`), so product pages, bag, delivery and payment all refuse them in one place.
- **Online payment (#41, #42):** a payment session creates a Razorpay order for the bag's total in paise, captured automatically when paid (`payment_capture: 1`); only what the provider returns is stored on the session, never what the browser sends. A new total gets a new Razorpay order. The storefront opens Razorpay Checkout with the session's order id and public key; card details never reach us. **Nothing from the browser is proof of payment:** placing the order (Medusa's `completeCartWorkflow` → our `authorizePayment`) asks Razorpay for the order's payments and accepts only one `captured` or `authorized` for the exact amount and currency in INR. Webhooks (`POST /hooks/payment/razorpay_razorpay`; events `order.paid`, `payment.captured`, `payment.authorized`; `payment.failed` is acknowledged and ignored, the shopper can pay again on the same Razorpay order) are checked with an HMAC-SHA256 signature over the raw body (constant-time compare) and only name the session; Medusa then authorises it through the same check, captures once and places the order once under a lock on the cart, so a shopper who closes the window after paying still gets their order. A payment check every 5 minutes (`src/jobs/reconcile-payments.ts`, `src/lib/payment-reconcile.ts`) settles bags that were paid but have no order after 15 quiet minutes: it places the order, or Medusa refunds the payment if the order can't be placed (#42), again on later runs if that refund fails. Medusa asks the provider about a payment only once, so `src/workflows/hooks/payment-still-there.ts` asks again before an order is placed on a payment recorded earlier; and a full refund whose answer was lost counts as done when Razorpay says the money went back. Placing an order is idempotent per bag (Medusa locks the cart and returns the existing order), so double clicks, retries and repeated webhooks make one order. **Request limit (EC-298):** when Razorpay answers 429, reads, order creation and refunds with a receipt are tried again up to 4 times with growing, partly random waits (8 seconds in all); capture and refunds without a receipt never are. The payment check reads one list of recent payments instead of asking about each unpaid bag, and the three jobs that ask Razorpay run at different minutes. Refunds go to Razorpay in paise. A payment left on no bag because the bag changed after paying is found from the provider's side every 15 minutes (`src/jobs/refund-payments-without-order.ts`, `src/lib/payment-orphans.ts`, provider adapter `src/modules/payment-razorpay/orphans.ts`; #208): Razorpay's captured payments (last 6 hours, 3 days once an hour, 10 days once a day; at least 30 minutes old, 100 a page) are matched to Medusa payments on orders by Razorpay payment id; one with no order, whose Razorpay order notes name one of our payment sessions and this deployment's tag (`PAYMENT_DEPLOYMENT_TAG`, else a hash of the database URL, so a laptop and staging sharing test keys never refund each other's payments) and which isn't an open bag's current payment, is refunded in full once. The final check and the refund run under the bag's lock (the one Medusa's cart completion takes), at most 20 refunds a run. Module `payment_check` keeps one `orphan_payment_refund` row per provider payment (unique, written before the refund; the row id is the refund receipt); admin lists them under **Payment refunds** (`GET /admin/v1/payment-checks/refunds`). Logged as errors for Sentry once it is wired in. **Package refunds (#44, #45):** cancellations and returns refund through Medusa's payment module on the checkout order's payment (ADR-007), one `package_refund` row per cancellation or return written first (module `order_care`, `src/lib/order-care/refunds.ts`); its id (plus a counter after each refund that failed at Razorpay, `src/lib/refund-status.ts`) is the idempotency key and the Razorpay refund `receipt`, and the Razorpay provider lists the payment's refunds before sending, so a retry after a timeout never refunds twice. A refund Razorpay has accepted but not paid stays on the way until its signed `refund.processed` or `refund.failed` message, or a slow check, settles it (EC-297, `src/lib/order-care/refund-settle.ts`; each provider's side is a `RefundStatusSource`). Capped by the package's payment allocation and by what is left on the payment; a refund on the payment no package refund explains stops package refunds until checked. Failed ones are retried every 15 minutes (`src/jobs/retry-package-refunds.ts`, 5 attempts), then listed in admin under **Cancellations and refunds**. Medusa's own admin Cancel order and Refund are refused on grouped orders (`src/api/order-care-routes.ts`). **Returns (#45):** `create-package-return` workflow (bag lock; our `package_return` then Medusa's return, undone together); moves in `src/lib/order-care/return-moves.ts` (lock per return; Medusa receive/cancel follow); return photos go through `src/lib/support-photos.ts` re-encoding into encrypted private storage; the return-abuse score (`src/lib/order-care/risk.ts`) also feeds COD eligibility.
- **Cash on delivery (#89):** provider `pp_cod_cod` (`src/modules/payment-cod`, always registered, offered in India by migration script `region-india-payment-cod`); it moves no money (authorised = COD pending; collection is captured on delivery once couriers report it, #91). `src/lib/cod.ts` decides per bag: brand `cod_enabled`; shopper signed in and not blocked (customer metadata `cod_blocked = true`, until the risk score in #45); every item allowed (product or category metadata `cod_allowed = false` turns it off, as does the seller's `cod_allowed`, a switch on each product's Seller box in admin); the total with the fee within `brand_config.cod_rules.max_order_total` (₹5,000 to start); delivery chosen. Courier COD by PIN code comes with #117. Decided 22 Dec 2026: the fee (`cod_rules.fee`, ₹49 to start, admin **Settings → Brands**) is charged inside the Standard delivery price while the bag is on COD, so the order split shares it across seller orders like delivery and it carries the delivery GST; order terms keep each seller order's share as `cod_fee`. A bag is on COD only through `cart.metadata.sbm_payment = "cod"`, written by `POST /store/v1/carts/:id/payment-method` (shoppers can't save `sbm_*` bag metadata), which re-prices delivery and makes the COD session; `GET /store/v1/carts/:id/cod` says whether COD is available and why not. `src/api/payment-guard.ts`: Medusa's payment-session route refuses COD, and other providers while the bag is on COD; completing a COD bag re-checks the rules and that delivery includes today's fee.
- **Saved addresses (#164):** Medusa's `/store/customers/me/addresses` routes (own addresses only), with `src/api/address-guard.ts` after Medusa's validation: Indian addresses only (6-digit PIN, state as its two-letter code in `province`, which the GST provider reads, +91 mobile, plain text, no metadata), country forced to `in`, at most 20 per account.
- **Bag addresses (#174):** `POST /store/carts` and `/store/carts/:id` run `cartAddresses` (same file): each address field present is checked the same way (state stored as its code, `IN-` prefix dropped), country must be `in`, and the only extra allowed is `billing_address.metadata.gstin` (valid GSTIN registered in the billing state). A billing address is always sent whole (Medusa merges partial address updates), and one sent without a GSTIN clears any stored one, so a GSTIN never sits beside a state it wasn't checked against. Medusa never returns address metadata, so `GET /store/v1/carts/:id/billing` gives the signed-in owner their bag's GSTIN. Every `/store/carts*` and `/store/orders*` response drops address metadata wherever it appears (`hideCartAddressMetadata`, e.g. a deleted line item's `parent` cart), whatever `fields` are asked for, so the GSTIN is never shown to someone who only holds a cart or order id. Checkout's "Deliver here" copies one of the shopper's own saved addresses (read on the server) to the bag. 60 bag updates a minute per visitor.
- **Privacy (#39, DPDP):** shoppers can download their data (`GET /store/v1/account/data`, a JSON file) and delete their account (`POST /store/v1/account/delete` with a fresh code sent to the account's own number). Decided 17 Dec 2026: erased at once, no grace period; refused while any order is in progress; orders are kept for GST with invoice data only (unlinked, email and address phone blanked; erasing them after the retention period is a later job). `src/workflows/erase-shopper-account.ts` hard-deletes the customer, addresses, sign-in identities, carts, newsletter sign-ups, sign-in code state and notification log (Medusa's own customer delete is a soft delete, which would keep the data); product requests keep their text without the email. Newsletter sign-ups and product requests are linked to the account only through a **confirmed** email (`customer.email`, set by email verification #34); the unconfirmed sign-up email is never used, since it could be someone else's. Steps have no compensation (erasure can't be undone); each is safe to rerun. Bag addresses are deleted with the bags (#80).
- **SMS and WhatsApp order updates (#92, ADR-003):** one mechanism for shopper texts: Medusa's notification module with one provider per channel (`whatsapp`, `sms`), configured in `medusa-config.ts`, several active at once. `src/lib/messages/channels.ts` sends WhatsApp first and falls back to SMS when WhatsApp fails, times out (`MESSAGE_SEND_TIMEOUT_MS`, 10 s) or isn't set up (or SMS first if the shopper chose it), logging only a failure code. Owner decision (25 Dec 2026): no vendor adapter yet. In development and tests the dev sender (`src/modules/notification-dev-messages`, a notification provider for `whatsapp` and `sms` that refuses to load elsewhere) takes them and logs only the template, channel and last 4 digits, never the text; anywhere else an unconfigured channel sends nothing and the message is recorded as failed (`not_configured`). A vendor is added later as a notification provider for its channel(s); templates are ids (`order-shipped`) and the vendor's own ids (DLT template id, WhatsApp template name) come from the brand's `notification_templates` (`{ "order-shipped": { "sms": "…", "whatsapp": "…" } }`). Sign-in codes do **not** use these channels: a message's text is kept in Medusa's notification row (`data.text`), and a code must never be stored. Sign-in keeps its own sender (`src/lib/otp/sender.ts`, only the `dev` sender for now). When a vendor is added, the real OTP sender must hand the code to the provider through a path that is never persisted (never `notification.data`, never a log line), e.g. calling the vendor's adapter directly with the code and storing at most a masked record. The subscriber `shopper-order-messages` (worker) texts the account's verified mobile (accounts only, never guests) on order placed, shipped (courier and tracking link), out for delivery, delivery failed (reason in shopper words), delivered, cancelled, and return requested / approved / pickup booked / received / refunded (event `sbm.return.status_changed`, emitted by return moves and return creation). Texts (`lib/messages/templates.ts`) fit one SMS with a typical link, hold the order number, link and courier only (no address, amount or items), and go out once per event and record (`message_log.event_key` unique). Preferences (`/store/v1/account/messages`) live in our own model, not customer metadata; marketing opt-ins are stored with consent and withdrawal times but nothing marketing is sent yet. Admin sees each shopper's messages on the customer page (no text, last 4 digits). Both are in the data download and deleted with the account.
- **Bag retention (#80, DPDP data minimisation):** a bag holds an email, addresses and a phone number, so the daily worker job `cart-retention` (02:15 IST, `src/lib/cart-retention.ts`, rules in `CART_RETENTION`) deletes abandoned ones with their address rows: guests' bags (no customer, or a customer without an account) after **30 days** without activity, signed-in shoppers' after **90** (activity = the latest change to the bag or its lines). Never deleted: completed bags and any bag an order or order group came from; bags with a recorded payment (left to the #42/#208 payment checks and logged as a warning); authorized sessions; pending or requires-more sessions changed in the last 7 days (longer than the checks' 3-day look-back). Each bag is re-checked under the cart's own lock (the key checkout takes) just before it is deleted. Pages walk an (updated_at, id) cursor so kept bags never block the rest; at most 2,000 deletions a run (an error is logged when reached). It also removes up to 500 address rows a run that no bag uses any more (left by earlier deletions). Logs counts only. Orders, invoices and payments keep their own records, so nothing needed for GST or refunds is lost.

---

## 8. Observability

- **Errors:** Sentry for the backend and storefront (Sprint 6).
- **Logs:** structured JSON logs from Medusa.
- **Uptime:** UptimeRobot or Better Stack checks on the storefront and API.
- **Alerts:** failed-login spikes, payment webhook failures, worker queue backlog, backup failures.
- **Performance:** k6 load tests against key endpoints, with a response-time budget: [load-test.md](load-test.md) (#51).

---

## 9. Repository layout

```text
petals-commerce/
├── .github/            CI, OSV-Scanner, Dependabot, PR template
├── docs/               PRD, app flow, architecture, ADRs, guidelines
├── docker-compose.yml  Postgres, Valkey, MinIO for local dev
├── deploy/             Server set-up, deploy and rollback script
├── brand/              Brand master files (logos, favicons, social image)
└── petals/             Turborepo (npm workspaces)
    ├── apps/backend/      Medusa server, worker and admin extensions
    └── apps/storefront/   Next.js storefront (+ Seller Centre)
```

---

## 10. Open questions

| Question | Notes |
|---|---|
| Seller Centre: route group or its own app | Starting as `/seller` in the storefront app; split if needed. |
| Postgres and Valkey: on the VM or managed free tiers | Compose mirrors the VM setup; Neon and Upstash are fallbacks. |
| Which payment, shipping and messaging vendors to start with | Code never depends on one vendor (ADR-003); pick per environment and add more later. |
| KYC vendor for automatic GSTIN/PAN lookup and penny drop | Later enhancement; manual verification at launch (12 Dec 2026). |
| Storefront hosting: the VM or Cloudflare Workers | Built for the VM (#55): one place to deploy and roll back, the shop reaches the backend without leaving the machine, and pages and photos are cached by Cloudflare in front. Workers can take over if the VM gets busy. |
