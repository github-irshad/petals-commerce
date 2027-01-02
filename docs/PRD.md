# Selected by Mike — Product Requirements

| | |
|---|---|
| **Product** | Selected by Mike (SBM), the first storefront on the Petals commerce engine |
| **Owner** | Irshad (Petals Group of Companies) |
| **Status** | Pre-launch, in build (Sprint 0) |
| **Last updated** | 8 Dec 2026 |
| **Sources** | Notion: *MVP Scope, Phases & Epics*, *Backend-First Sprint Plan*, *Selected by Mike: Seller Flow & Dashboard Notes*, *Plan & Decisions*. Designs: *Selected by Mike — Storefront Pages* and the *Selected by Mike* design system |

When this file and Notion disagree, the newer Notion decision wins. Update this file in the same PR that acts on the change.

---

## 1. Purpose

Selected by Mike is a **curated marketplace** for fashion and beauty in India. Independent sellers (boutiques, small makers, brands) list their products. Mike hand-picks what goes live. Shoppers buy from one trusted storefront, and each seller ships their own package.

Two promises set it apart from open marketplaces:

1. **Hand-picked by Mike.** Every product is reviewed before it is listed, and Mike explains why it was picked.
2. **Verified sellers.** Every seller passes KYC (GSTIN, PAN, bank check, documents) before they can sell.

Products keep their **own brand names**. Selected by Mike curates; it never rebrands.

> Wording rule: say "Hand-picked by Mike" and "Verified sellers". Never "checked by Mike", because Mike does not inspect each order.

### Why now

Small Indian sellers with an Instagram following but no website have two poor choices: open marketplaces where they are lost in noise and fee slabs, or running their own store. A curated store with a strong point of view gives them a trusted shop window. It gives shoppers a short, reliable list instead of endless search.

### Why a custom engine

The engine is Medusa.js (backend) plus a Next.js storefront, chosen in Nov 2026 over WordPress/WooCommerce/Dokan for security and maintainability. It is built to be **reused across future brands** (Phase 4) and is domain-agnostic: fashion and beauty are the first use, not a limit.

---

## 2. Users

| User | Who they are | Where they work |
|---|---|---|
| **Shopper** | Indian online shoppers, mobile-first, who want curated fashion and beauty they can trust and are tired of fakes and endless choice. Includes boutiques buying fabric in bulk (B2B, with a GSTIN). | Storefront (web, responsive) |
| **Seller** | Boutiques, small makers and brands, often run from a phone, with a printer for labels. | Seller Centre |
| **Mike (curator / admin)** | Approves sellers and products, sets curation content, watches quality. | Medusa admin + custom admin screens |
| **Ops / support** | Handles tickets, returns disputes, seller claims, grievances. | Admin |

---

## 3. Jobs to be done

### Shopper

- When I want something to wear or a skin-care product, **I want a short list of things someone with taste has already vetted**, so I don't waste time and money on fakes or bad quality.
- When I'm unsure about a product, **I want to know why it was picked, what it pairs with, how it fits and (for skin and hair care) its lab report**, so I can buy with confidence.
- When I check out, **I want to sign in with my mobile number, see delivery cost and dates per seller, and pay how I like (UPI, card, net banking or COD where allowed)**, with no surprises.
- After I buy, **I want to track each package and return things easily** within the return window.

### Seller

- When I join, **I want to sign up in a few steps from my phone and get verified quickly**, so I can start selling.
- When I list products, **I want to know exactly what I'll be paid after fees before I list**, and see where my listing is in review.
- When an order comes in, **I want an instant alert, a one-tap pickup booking, and a printed label and invoice**, so shipping takes minutes.
- Every week, **I want a clear payout and GST paperwork I can hand to my CA.**

### Mike / admin

- **I want every seller and product to pass my review before shoppers see it**, and a big price change after approval to come back to me.
- **I want to tell each product's story** (Mike's pick badge, "Why Mike picked it", "Pairs well with") so the curation is visible.
- **I want bad sellers caught by the data** (late dispatch, defects, swapped returns), not by me noticing.

---

## 4. Scope

### Phases

| Phase | What | Public? |
|---|---|---|
| **1 – MVP** | One storefront (Selected by Mike) on the shared engine, with the full shopper flow | No, internal milestone |
| **2 – Influencers** | Influencer dashboard, referral tracking, commissions | — |
| **3 – Multi-vendor** | Seller onboarding, Seller Centre, approvals, payouts (now planned as Seller S1–S5) | — |
| **4 – Second brand** | A new brand on the same engine (new sales channel, key, config, theme) | — |

**Public release happens only when the multi-vendor and influencer features are finished.** The business runs with **no own inventory** for at least the first 1–2 years: sellers list, ship and receive returns.

### Build order (decided 7 Dec 2026)

Seller and admin side first, built front and back together:

Sprint 0 → Sprint 1 (+ seller model) → Seller S1 → Seller S2 (with Sprint 2) → Sprints 3–5 → Seller S3 → S4 → S5 → Sprints 6–7.

Goals in order: a working app locally (after Seller S5), then the dev server (Sprint 7), then the live domain (pre-launch). The sprint board's *Work order* view is the source of truth for what's next.

### Categories at launch

Three main categories (EC-334): **Women** and **Men**, each with clothing and ethnic wear (fabrics under women's ethnic wear), and **Hair and skin** with hair care and skin care. **Footwear**, **bags** and **accessories** are one category each (EC-343): the product says who it is suitable for (women, men or both), and the menus list it under Women and Men, where it opens with that filter on. The team can change it on the product page in admin (EC-345).

### In scope (MVP + seller side)

**Shopper storefront** (designed in *Selected by Mike — Storefront Pages*)

1. **Homepage:** curated picks, banners, newsletter sign-up, "Request a product".
2. **Category and search:** listing, sorting, search. Shared filters (category, brand, colour, price, highlights) always show. Size and type filters appear only after a category is chosen, because sizing differs by category.
3. **Product page:** variants (size, colour, shade, volume), brand, seller name and city, Mike's pick badge, "Why Mike picked it", size guide, "Pairs well with", returnable flag, low-stock label, ships-in days, pincode delivery check.
4. **Skin- and hair-care product page:** everything above plus ingredients, net quantity, expiry or best-before, manufacturer details, and the **lab report** (lab, NABL certificate no., date, batch, PDF). Lab reports are required for these categories.
5. **Bag:** add, update, remove; persistent for signed-in shoppers; guest cart merges on sign-in; items grouped into **one package per seller**.
6. **Checkout:** address, per-seller delivery charge and estimate, optional GSTIN (B2B), online payment through our payment providers, cash on delivery where allowed, confirmation.
7. **Account:** mobile + one-time-code sign-in (no passwords; the same code creates the account), optional verified email, profile (birthday, sizes, change number), saved addresses, wishlist, orders, per-package tracking, returns, message preferences, delete account and download data.
8. **Help:** help centre, support tickets, grievance form with escalation to the grievance officer.
9. **System states:** empty, loading, error, no internet, slow network, no results, permission denied, session expired, form validation, success.
10. **Legal pages:** terms, privacy, refund and shipping policies (needed for payment gateway approval).

**Seller Centre** (Seller S1–S5)

1. **Onboarding:** 5-step sign-up with save and resume (business, pickup address, bank, documents, agreement). Encrypted document upload, agreement e-sign. **At launch, Irshad verifies each seller, their GSTIN, PAN and bank details personally (in person or by call)** and marks each check verified in the admin queue (decided 12 Dec 2026). Automatic GSTIN/PAN lookup and the ₹1 penny-drop bank check are later enhancements behind the same KYC interface. Changes to bank or GST details go back through verification.
2. **Catalogue:** products table with status tabs (All, Active, Inactive, Pending approval, Rejected), stock and price edited in place, add-product form by category, fee preview, CSV bulk upload.
3. **Product approval:** Draft → Pending review → Live, or sent back with a reason. A price change over 30% after approval goes back to review.
4. **Batch stock** for skin and hair care: batch, manufacturing and expiry dates, first-expiry-first-out, auto off-sale under 6 months of shelf life.
5. **Orders and shipping:** order queue with accept time limits, pack-and-ship with volumetric weight, platform courier through our shipping providers or self-ship with tracking, label and GST invoice, dispatch deadlines from working days and cut-off, vacation mode.
6. **Fees, payouts and tax:** commission engine, 7-day payout cycle, TCS (0.5%) and GSTR-8 data, monthly fee invoice and credit notes, GSTR-1 reports (B2B, B2C, HSN).
7. **Health and claims:** return review and claims with tag-code check, performance metrics (warning → restricted → paused) with appeals, repeat-account detection.
8. **Home and help:** orders to ship, today's sales, account health, next payout, announcements, editable help tips and per-page FAQs.

**Admin (Mike and ops)**

Seller verification queue, product review screen, curation fields, order status management, returns and return-abuse flags, courier and pincode rules (exclusions, COD blocklist, RTO tracking), help content, audit trail of admin actions, price changes and refunds.

### Out of scope for now

- Own inventory and warehousing.
- Free delivery (decided Dec 2026; see open decisions).
- Direct seller-to-shopper chat. Shopper messages go through our support team.
- Seller advertising, paid services and seller-funded coupons.
- B2B (business) pricing.
- Google login (stretch goal in Sprint 3).
- Heavy or bulky items over a set weight.
- Malayalam UI (help content is stored so it can be added later without code changes).

---

## 5. Key rules

### Delivery

- Each seller ships separately. The delivery charge is the sum of each seller's charge, shown per package.
- **Each package's charge comes from flat slabs by weight and zone** (decided 13 Dec 2026, board #195), the same idea as marketplace weight-handling fees. The shopper pays it; there is no free delivery at launch.
  - **Weight:** the higher of the actual weight and the volumetric weight (L × W × H in cm ÷ 5,000), rounded up to the next slab (for example 0.5 kg steps).
  - **Zone:** from the seller's pickup pincode to the delivery pincode: local (same city), regional (same state or zone), national (rest of India), and special areas (North-East, J&K, islands).
  - **Rates:** a table of zone × weight slab, editable in admin (brand shipping rules). Nothing is hard-coded. The courier's real cost is what we pay through the shipping provider; any gap between it and the slab is ours, and the slabs are reviewed against real costs once orders run.
- Pincode check gives deliverability and a delivery estimate. Until a courier is connected, the zone is read from the two PIN codes (ADR-006) and admin can block PIN codes and prefixes; arrival = the seller's ships-in days plus the zone's transit days.

### Unit economics (decided 13 Dec 2026, board #197; changed 27 Dec 2026)

The working model for one order. Every rule here must be changeable in admin at any time, for new orders only (§ Rules in force at order time). Built so far: commission and fixed fee (#119), delivery rates, the COD fee and limit, and the return window. The discount limit and influencer pay come with their own board cards.

| Item | Working value |
|---|---|
| Average order value | ₹1,500–1,600 |
| Delivery | Paid by the shopper: the sum of each seller's delivery charge. No free delivery at launch |
| Commission | 15%, can differ per category (was 12% until 27 Dec 2026) |
| Fixed fee | About ₹20 per order |
| Payment gateway | About 2% |
| Shopper discount we pay for | Up to 10% of the item value for now; comes out of our share, not the seller's |
| Influencer pay (Phase 2) | A percentage or a fixed amount per sale, set per campaign |
| Discount + influencer pay | Together at most ₹100 per ₹1,000 of item value |
| Running costs (hosting, SMS, failed deliveries) | About ₹40 per order, whatever its value: a working estimate, to be checked against real costs |
| RTO | Absorbed by the platform for now (§ Returns) |
| Shopper discount we pay for | Up to 10% of the item value; comes out of our share, not the seller's (§ Coupons) |

Example, ₹1,000 order: commission ₹150 + fixed fee ₹20 = ₹170 to us. Gateway about ₹25 and running costs about ₹40 leave about ₹105. With the full ₹100 of discount and influencer pay, about ₹5 is left. Running costs are per order, so small orders are the risk: with the cap fully used, orders below about ₹785 lose money.

Follow-ups: seller fees are in § Seller fees (board #198); delivery charges are flat slabs by weight and zone (§ Delivery, board #195).

### Coupons and who pays for them (27 Dec 2026, board #266)

Everything here is a versioned rule in admin (Money rules), changeable at any time for new orders. The values are placeholders for the demo to sellers.

- **We pay for coupons** by default, so a coupon doesn't change what the seller gets: fees, TCS and payout are worked out on the price before our part. A coupon can also be paid by the seller, or split by percent. (Claude's suggestion as the default; not confirmed by Irshad.)
- **Limit:** we pay at most 10% of the items' value before the coupon (Irshad). A percentage coupon above it can't be saved, a code above it can't be added to a bag, and the bag is checked again before paying.
- **Influencer codes** need a bag of at least ₹999, without delivery (Irshad); each code can set its own minimum. That it is counted before the discount, and that the shopper gets no discount below it, are Claude's reading, not confirmed.
- **For a CA to confirm (#126):** how a discount we pay for shows on the seller's invoice, and the TCS base. Today the invoice shows what the shopper paid, and TCS is taken on the price before our part.

### Cash on delivery

COD shows only when **all** of these are true. Otherwise it shows as "Not available for this order" with the reason.

1. The shopper is eligible: verified phone, account history, delivered orders, no past refused or returned COD parcels (risk score).
2. Every item is COD-enabled, set by admin per product, category or seller.
3. The order total is within the COD limit, and the courier supports COD at that pincode.
4. The shopper has no other cash on delivery order open (Irshad, 27 Dec 2026; the number is a brand setting, `cod_rules.max_open_orders`). An order is finished once it is delivered and its return period is over, with no return under way. Claude's reading, not confirmed: a checkout with several sellers is one order, a package cancelled before it ships or lost by the courier frees the shopper, and one they refused does not until its courier cost is paid or waived (#271). Paying online is always possible.

A COD fee applies.

### Returns

- The return window and rules come from the brand's return-policy config.
- Return-abuse controls from day one: flag shoppers with a high return rate.
- Fabrics and bags carry a Selected by Mike tag with a unique code. A return without the tag, or with the wrong code, is refused or treated as a swap. Skin and hair care returns are matched on batch number.
- Default return window: 3 days from delivery (brand setting).
- **Who pays on cancellations, refusals and returns** (12 Dec 2026, changed by Irshad 27 Dec 2026): every case is a setting in admin → Money rules (#267), kept by each order when it is placed. A shopper who changes their mind, or refuses a parcel they paid for, pays the courier both ways and the payment charge out of the refund. Damaged, wrong or not as expected: nothing comes off. Refused cash on delivery: we and the seller share the courier cost, and it can go on the shopper's next order (#271; built, switched off until a lawyer has checked it). The courier fails: the shopper gets everything back. Details, and which rows are only suggestions: [lifecycles.md §4.1](lifecycles.md).
- **Seller claims** (decided 12 Dec 2026, admin-configurable): inspect within 48 h, file within 7 days, evidence (sealed-package photo, content photos, unboxing video above a value threshold, reason), automatic tag/batch/weight checks, decision within 5 working days, 8% tolerance rule, one appeal. Details: [lifecycles.md §8](lifecycles.md).

### Seller fees (decided 13 Dec 2026, board #198; 15% since 27 Dec 2026)

- **Commission:** 15% of the item price for every category at launch. The rate is stored per category, so the admin can change one category later without a code change.
- **Fixed fee:** ₹20 per order (per seller package).
- **No price slabs at launch:** the same 15% at every price. The fee table (#119) can hold price bands per category when we want them; in a package of several items the fixed fee is charged once, the highest among them.
- **GST on our fees:** 18% GST is added to the commission and fixed fee and shown as "fee + GST"; sellers can usually claim it back as input tax credit. A CA to confirm.
- **When:** fees are deducted from the seller's payout, once the return window has closed.
- Shipping charged to sellers (post-dispatch cancels, shopper-choice and seller-fault returns) follows § Returns and docs/lifecycles.md §4.1.

Example, ₹1,550 item, delivered and kept: commission ₹232.50 + fixed fee ₹20 = ₹252.50, plus 18% GST ₹45.45 = ₹297.95 in fees. Before TCS (0.5% under GST, taken on the net value) the seller gets ₹1,550 − ₹297.95 = **₹1,252.05**. The delivery charge the shopper paid goes to shipping, not to the seller, unless the seller ships the order themselves: then the seller keeps it and pays their own courier (decided 26 Dec 2026).

### Rules in force at order time

Every order follows the rules that applied when it was placed. New fees, delivery rates, return windows, COD rules, terms or policies apply only to orders placed after they take effect; earlier orders keep their own rules to the end, including returns, claims and payouts.

- At order placement each seller order stores a snapshot of what it was sold under: the fee rule and its rates, the delivery zone, weight slab and charge, the return window, whether it was COD, and the version of the shopper terms and policies and of the seller agreement in force.
- Payouts, refunds, returns and claims for that order are worked out from the snapshot, never from today's settings.
- Fee rules, rate tables, the return window and policy documents are versioned with an "effective from" time; a change is a new version, never an edit of the old one.
- Exception: tax follows the law. If a GST or TCS rate changes, the rate due on the invoice or payout date applies.

### Profit or loss per order

Mike can see, for every order, whether it made money and how much: our earnings (commission, fixed fee, delivery charged) minus what it actually cost us (payment gateway fee, courier cost, absorbed RTO, influencer payout, refunds and claims we bear, discounts we fund, packaging). The figure is provisional until the return window closes, then final. The admin list can show loss-making orders only, with totals by seller, category and period. Running costs nobody bills per order (hosting, SMS, handling returns) are a flat estimate, ₹40 to start with, shown apart. Built (#203); the cost estimates are set in Money rules.

### Tax

- HSN, GST rate and unit live on the product. Invoices are frozen once issued; corrections go through credit notes.
- "Same state" means the seller's GST state and the delivery state (each seller is the supplier, not the marketplace). Same state: CGST + SGST. Different states: IGST. Within a union territory without a legislature (Chandigarh, Ladakh, Lakshadweep, Andaman and Nicobar, Dadra and Nagar Haveli and Daman and Diu): CGST + UTGST. A delivery charge covering several sellers' packages is split by each package's share.
- Every fee charged to sellers carries 18% GST on a proper tax invoice.

### Security and privacy

- No passwords for shoppers. OTP limits: resend timer, 3 wrong attempts then a 15-minute wait, at most 10 codes a day per number (so at most 30 guesses a day), and an hourly cap on codes for all numbers (SMS spend; past it only numbers with an account get codes). Rate limiting and short-lived tokens on auth routes.
- Admin users must use two-step sign-in (authenticator app, with recovery codes): the admin is blocked until it is set up (#37). Cloudflare Access is added on top when deployed. Sellers get two-step login.
- Sellers only ever see their own products, orders and payouts.
- Seller documents are encrypted and visible to the onboarding team only.

---

## 6. Success measures

**Build (per sprint):** each sprint ends with its demo working through the API and admin (see the sprint plan). Definition of Done: code reviewed, CI green (lint, typecheck, tests, dependency scan), integration tests for new endpoints, docs updated, no secrets in code, works in Docker locally.

**Business (to set before launch):**

| Measure | Target |
|---|---|
| Sellers live at launch | ~10 (from the original plan; to confirm) |
| Seller verification time | To set |
| Late dispatch rate | Under 2% (default, editable) |
| Pre-fulfilment cancel rate | Under 2% (default, editable) |
| Valid tracking rate (self-ship) | Over 95% (default, editable) |
| Order defect rate (60 days) | Under 1% (default, editable) |
| Average order value, conversion, return rate | To set |

---

## 7. Open decisions

| Decision | Notes |
|---|---|
| ~~Fee model~~ | Decided 13 Dec 2026 (§5 Seller fees). |
| Free-delivery threshold | Off for now. Earlier idea: free above ~₹1,500 for single-seller orders, with a different rule for multi-seller orders. |
| Shipping vendors | Provider-neutral (ADR-003). Compare COD and RTO charges and wallet rules across Shiprocket, NimbusPost, Shipway, iThink and others; can run several. |
| ~~Delivery charge model~~ | Decided 13 Dec 2026 (§5 Delivery). |
| ~~Return disputes~~ | Decided 12 Dec 2026 (§5 Returns). |
| ~~Unit economics~~ | Decided 13 Dec 2026 (§5 Unit economics). |
| Tax | A CA to confirm GST rates, TCS and filing dates. |
| OTP channel | Provider-neutral: SMS (needs DLT registration), WhatsApp or both with fallback. |
