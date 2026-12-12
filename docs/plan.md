# Plan

A copy of the Notion **🏃 E-Commerce Sprint Board** (*Work order* view), so the plan can be read from the repo. **Notion is the source of truth.** If this file and the board disagree, the board wins. Refresh this file when a sprint closes.

Snapshot: **9 Dec 2026** (execution order updated 11 Dec 2026). Status: ✅ Done · 🔄 In progress · ⛔ Blocked · blank = To do.

Related: [PRD.md](PRD.md) (scope and build order), [architecture.md](architecture.md), [backend-schema.md](backend-schema.md).

## Build order

Sprint 0 → Sprint 1 → Seller S1 → Seller S2 (with Sprint 2) → Sprints 3–5 → Seller S3 → S4 → S5 → Sprints 6–7 → Phase 1b → Pre-launch.

Goals in order: a working app locally (after Seller S5), then the dev server (Sprint 7), then the live domain (pre-launch). Within a sprint, work P0 before P1 before P2.

Phase 0 (business and legal setup) runs alongside the build and is tracked on the board only.

---

## Execution order (agreed 11 Dec 2026)

Rule: **a task starts only when every card in its "Blocked by" field on the board is Done.** Decisions are brainstormed with Claude, written into the PRD, and only then built on. Phase 0 business setup runs in parallel (owner) and only gates live payments and launch.

**Gates (decisions and docs that other work waits on)**

| Gate | Blocks |
|---|---|
| ~~D1 Seller verification approach~~ | **Decided 12 Dec 2026:** manual verification at launch in the admin queue (#102); #98, #99 moved to post-launch enhancements |
| D2 Unit economics | D3, D4, #89 COD rules |
| D3 Seller fee model | #103 seller agreement, #108 products table, #109 add product, #119 commission engine, #120 fee preview |
| D4 Delivery charge model | #103 seller agreement, #40 cart + shipping, #88 packages + charges, #89 COD rules, #114 shipping interface, #119, #61 policy pages |
| D5 Return dispute rules | #103 seller agreement, #45 returns, #127 return review, #128 claims, #61 policy pages |
| L Lifecycles doc | #40, #44 order lifecycle, #45 returns, #88, #127 |

**Order**

1. **Decisions and docs (start of Seller S1):** ~~D1~~ (decided: manual) → D2 → D3 → D4 → ~~D5~~ (decided 12 Dec) → ~~lifecycles doc~~ → ~~OpenAPI spec~~ (both done).
2. **Seller S1:** #97 sign-up API → #100 documents → #101 sign-up UI → #102 verification queue → #103 agreement + e-sign → #104 product approval → #105 product review → #106 notifications, admin brand settings screen (P1) → ERD, admin seller picker (P2).
3. **Seller S2 + Sprint 2 (together):** Valkey for events/cache → #28 product CRUD → #29 Legal Metrology → #30 images on MinIO → #31 pricing/coupons → #84 curation → #85 lab reports → #32 store API + filters → #107 Seller Centre shell → #108 products table → #109 add product → #110 batch stock → shopper epic **Browse and discover** (product card → header/homepage → category → search → product page → beauty page) → #94, #111, #112 → #95 (P2).
4. **Sprint 3:** #33 OTP sign-in → #36 rate limits + Turnstile → #37 admin 2FA → #39 DPDP → #35 profile/addresses → #86 wishlist → #34 email verification → shopper epic **Sign-in and account** → #38 Google login (P2).
5. **Sprint 4:** GST by seller state → #40 cart + shipping options → #41 payment interface → #42 webhooks + idempotency → #79 cart merge + limits → #87 pincode check → #88 packages + charges → #89 COD rules → shopper epic **Bag and checkout**. (#43 gateway KYC once Phase 0 GST and bank account exist.)
6. **Sprint 5:** #44 order lifecycle → #90 billing + invoices → #91 courier tracking → #45 returns → #46 emails → #47 grievance → #93 help + tickets → #92 order messages → #80 cart retention → shopper epic **Orders, returns and help**.
7. **Seller S3:** #114 shipping interface → #113 order queue → #115 pack and ship → #116 dispatch deadlines → #117 pincode rules → #118 shipping ops.
8. **Seller S4:** #126 CA review (start early, runs in parallel) → #119 commission engine → #120 fee preview → #121 payout ledger → #122 TCS → #123 fee invoices → #124 GSTR-1 → #125 payouts UI.
9. **Seller S5:** #127 return review → #128 claims → #129 performance → #130 repeat accounts → #131 seller settings.
10. **Sprint 6 → Sprint 7 → Phase 1b (storefront polish) → Pre-launch** (incl. replacing placeholder contacts and business IDs) → Post-launch.

## Sprint 0: Foundation

| # | Task | P | Status |
|---|---|---|---|
| 13 | Write PRD.md | P0 | ✅ |
| 14 | Write app-flow.md | P0 | ✅ |
| 15 | Write architecture.md | P0 | ✅ |
| 16 | Write CLAUDE.md | P0 | ✅ |
| 19 | Scaffold Medusa app + private repo | P0 | ✅ |
| 20 | Docker Compose: Postgres, Valkey, MinIO | P0 | ✅ |
| 21 | .env.example and secrets hygiene | P0 | ✅ |
| 22 | CI: lint, typecheck, tests, OSV-Scanner + Dependabot | P0 | ✅ |
| 57 | Write frontend-guidelines.md | P0 | ✅ |
| 17 | Write backend-schema.md, plan.md, README.md | P1 | 🔄 |
| 18 | Set up Claude Code plugins and MCPs | P1 | |
| 23 | Integration test setup + ADR-001/002 | P1 | |
| 78 | Run /security-review in CI on every PR | P1 | |

## Sprint 1: Multi-brand core

| # | Task | P | Status |
|---|---|---|---|
| 24 | India region, INR, GST tax setup | P0 | |
| 25 | Stock location + Fashion sales channel and key | P0 | |
| 26 | Brand config model | P0 | |
| 82 | Shared UI kit: components and UI states | P0 | |
| 96 | Seller model: every product, order and payout belongs to a seller | P0 | |
| 27 | Flexible attribute model + seed script | P1 | |

## Seller S1: Onboarding and approval

| # | Task | P | Status |
|---|---|---|---|
| 97 | Seller sign-up API: 5 steps, save and resume | P0 | |
| 98 | Enhancement: automatic GSTIN/PAN verification (moved post-launch) | P2 | |
| 99 | Enhancement: automatic bank check, penny drop (moved post-launch) | P2 | |
| 100 | Seller document upload (encrypted) | P0 | |
| 101 | Seller sign-up UI (steps 1–5, review status page) | P0 | |
| 102 | Admin: seller verification queue | P0 | |
| 103 | Seller agreement and e-sign | P0 | |
| 104 | Product approval workflow | P0 | |
| 105 | Admin: product review screen for Mike | P0 | |
| 106 | Seller notifications: WhatsApp, SMS, email, push | P1 | |

## Seller S2: Catalogue and stock

| # | Task | P | Status |
|---|---|---|---|
| 107 | Seller Centre shell: login, side nav, phone tab bar, dashboard | P0 | |
| 108 | Seller products table: status tabs, inline stock and price | P0 | |
| 109 | Add product form by category | P0 | |
| 110 | Stock by batch: expiry, FEFO, auto off-sale | P0 | |
| 111 | Bulk product upload (CSV template) | P1 | |
| 112 | Editable help tips and page FAQs | P1 | |

## Sprint 2: Catalogue and pricing

| # | Task | P | Status |
|---|---|---|---|
| 28 | Product CRUD, variants, inventory | P0 | |
| 29 | Legal Metrology + country of origin fields | P0 | |
| 30 | Image upload to S3-compatible store with validation | P0 | |
| 31 | Pricing, price lists, coupons | P0 | |
| 32 | Store API: listing, filters, search, pagination | P0 | |
| 84 | Curation fields (Mike's pick, why picked, size guide, pairs with) | P0 | |
| 85 | Lab report fields for skin and hair care | P0 | |
| 132 | Storefront: homepage, category and search, product pages | P0 | |
| 94 | Homepage content + weekly picks newsletter | P1 | |
| 95 | Request a product | P2 | |

## Sprint 3: Auth and accounts

| # | Task | P | Status |
|---|---|---|---|
| 33 | Sign-in with mobile number + OTP | P0 | |
| 36 | Rate limiting on auth and OTP + Turnstile | P0 | |
| 37 | Admin 2FA policy | P0 | |
| 39 | Delete account + download my data (DPDP) | P0 | |
| 133 | Storefront: sign-in, sign-up and account pages | P0 | |
| 34 | Optional email verification | P1 | |
| 35 | Profile, addresses, session revoke | P1 | |
| 86 | Wishlist API + move from bag | P1 | |
| 38 | Google login | P2 | |

## Sprint 4: Cart and payments

| # | Task | P | Status |
|---|---|---|---|
| 40 | Cart APIs + shipping options | P0 | |
| 41 | Razorpay payment provider | P0 | |
| 42 | Webhook signature check + idempotency keys | P0 | |
| 43 | Razorpay KYC | P0 | ⛔ |
| 79 | Guest cart merge at login + cart limits | P0 | |
| 87 | Pincode delivery check + delivery estimate | P0 | |
| 88 | Per-seller packages and delivery charges | P0 | |
| 134 | Storefront: bag and checkout | P0 | |
| 89 | Cash on delivery rules | P1 | |

## Sprint 5: Orders and returns

| # | Task | P | Status |
|---|---|---|---|
| 44 | Order lifecycle + cancellations | P0 | |
| 45 | Returns flow + return-abuse risk score | P0 | |
| 46 | Transactional emails | P0 | |
| 47 | Grievance form + auto-acknowledgement | P0 | |
| 90 | Billing address + GST invoice per order | P0 | |
| 91 | Courier integration + package tracking | P0 | |
| 135 | Storefront: orders, tracking, returns and help pages | P0 | |
| 80 | Cart retention scheduled job | P1 | |
| 92 | SMS / WhatsApp order updates + message preferences | P1 | |
| 93 | Help centre + support tickets | P1 | |

## Seller S3: Orders and shipping

| # | Task | P | Status |
|---|---|---|---|
| 113 | Seller order queue: accept within time limit | P0 | |
| 114 | Shipping provider adapter + Shiprocket | P0 | |
| 115 | Pack and ship screen | P0 | |
| 116 | Dispatch deadlines | P0 | |
| 118 | Ops: Shiprocket account, pickup addresses, tags and pouches | P0 | |
| 117 | Pincode rules: courier exclusions, COD blocklist, RTO | P1 | |

## Seller S4: Fees, payouts and tax

| # | Task | P | Status |
|---|---|---|---|
| 119 | Commission engine | P0 | |
| 120 | Fee preview and per-order earnings | P0 | |
| 121 | Payout ledger and 7-day payout cycle | P0 | |
| 122 | TCS 0.5% + GSTR-8 data | P0 | |
| 123 | Monthly fee invoice and credit notes | P0 | |
| 124 | GSTR-1 sales reports | P0 | |
| 125 | Payouts and tax UI (seller) | P0 | |
| 126 | CA review: operator GST, TCS, GSTR-8, fee SAC | P0 | |

## Seller S5: Health and claims

| # | Task | P | Status |
|---|---|---|---|
| 127 | Seller return review screen | P0 | |
| 128 | Return claims with tag-code check | P0 | |
| 129 | Seller performance metrics and actions | P1 | |
| 130 | Repeat-account detection | P1 | |
| 131 | Seller settings UI | P1 | |

## Sprint 6: Hardening

| # | Task | P | Status |
|---|---|---|---|
| 48 | Sentry + structured logs | P0 | |
| 50 | Security headers, strict CORS, input validation review | P0 | |
| 49 | Audit trail subscriber | P1 | |
| 51 | k6 load test + backups and restore test | P1 | |
| 52 | Incident playbook (CERT-In 6h, DPDP breach) | P1 | |

## Sprint 7: Staging and CD

| # | Task | P | Status |
|---|---|---|---|
| 53 | Oracle A1 VM (India region) hardening | P0 | |
| 54 | Cloudflare: DNS, Tunnel, Access, R2, Turnstile, Email Routing | P0 | |
| 55 | CD pipeline + smoke tests + rollback | P0 | |
| 56 | Pentest on staging | P1 | |

## Phase 1b: Storefront polish

| # | Task | P | Status |
|---|---|---|---|
| 59 | SEO foundations | P0 | |
| 60 | PostHog analytics + funnel + replay masking | P0 | |
| 61 | Policy pages | P0 | |
| 62 | Five FAQs + AEO Q&A content | P1 | |

## Pre-launch

| # | Task | P | Status |
|---|---|---|---|
| 63 | Email deliverability: SPF, DKIM, DMARC | P0 | |
| 64 | Launch security checks | P0 | |
| 65 | Live payment test + refund | P0 | |
| 66 | Playwright E2E + manual device tests | P0 | |
| 68 | Search Console, Bing, Google Business Profile | P0 | |
| 69 | Support channels: WhatsApp, email, bug report | P0 | |
| 67 | PageSpeed + Knip cleanup | P1 | |
| 70 | Demo video | P1 | |

## Later

Post-launch (#71 reviews, #72 GEO outreach, #73 code copyright, #81 abandoned-cart email, #83 blue-green deploys), Phase 2 influencers (#74) and Phase 4 second brand (#77). See the board.
