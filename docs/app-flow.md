# Selected by Mike — App Flow

Every screen in the MVP and the steps between them, for shoppers, sellers and admins.

| | |
|---|---|
| **Design source** | *Selected by Mike — Storefront Pages* design canvas (Claude artifact). Frame names in this doc match the canvas. |
| **Scope source** | [PRD.md](./PRD.md) |
| **Last updated** | 8 Dec 2026 |

**Breakpoints designed:** 344 (Fold cover), 360 (budget Android), 393 (iPhone), 412 (Pixel/Galaxy), 690 (Fold open), 800/820 (tablet portrait), 1180/1280 (tablet landscape) and 1440 (desktop, fluid). The account, help, seller and system-state screens are designed at 393 and 1440.

**Routes** are the planned Next.js App Router paths. The starter keeps a `[countryCode]` segment; we sell in India only, so it is always `/in`, and it is left out below. Routes marked *(starter)* already exist in the scaffold and will be reworked.

---

## 1. Shopper storefront

### 1.1 Main journey

```mermaid
flowchart LR
  Home[Homepage] --> Cat[Category]
  Home --> Search[Search]
  Home --> PDP[Product page]
  Cat --> PDP
  Search --> PDP
  Search -->|no results| Req[Request a product]
  PDP -->|Add to bag| Bag[Bag]
  PDP -->|Save| Wish[Wishlist]
  Bag --> CO1[Checkout 1 · Sign in with mobile]
  CO1 --> CO2[Checkout 2 · Delivery address]
  CO2 --> CO3[Checkout 3 · Packages and payment]
  CO3 -->|Razorpay or COD| Placed[Order placed]
  Placed --> Orders[Account · Orders]
  Orders --> Detail[Order detail and tracking]
  Detail --> Return[Return request]
  Detail --> Help[Report a problem]
```

### 1.2 Screens

| Screen | Canvas frames | Route | What happens |
|---|---|---|---|
| **Homepage** | Home · 344–1440 | `/` *(starter)* | Hero ("Things worth keeping"), Shop by category, **Mike's picks** this week, Meet Mike, The brands, "How we select", newsletter ("Mike's picks, once a week"). Header: search, Account, Wishlist, Track order, Bag. |
| **Category** | Category · 360–1440 | `/categories/[...category]` *(starter)* | Breadcrumb, title and intro, filter panel (desktop) or Filter sheet (phone), sort (Newest, Price ↑, Price ↓), active-filter chips with Clear all, product grid, "Showing N of M" + Load more. |
| **Search** | Search · 360–1440 | `/search?q=` *(starter: `/search`)* | Same layout as Category. Shared filters always show: Category, Brand, Colour, Price, Highlights. Size and Type filters show only once a category is picked ("Shoes, bags and belts are sized differently"). |
| **Product page** | Product · 344–1440 | `/products/[handle]` *(starter)* | Gallery (swipe on phone), Mike's pick badge, brand, name, price "Inclusive of all taxes", colour, size + Size guide, Add to bag (needs a size first), **Why Mike picked it**, pincode **Check delivery**, "Hand-picked by Mike", return text, "Ships in N days", the ways to pay (EC-285), "Sold and shipped by [Seller], [City]. Returns go back to the seller." Accordions: Details, Size and fit, Care, Returns (with what a return costs from the money rules in force, EC-285), Warranty (when the seller gave one, or "No warranty"), Seller, Label details (country of origin by name). **Pairs well with**. Sticky add-to-bag bar on phone. |
| **Skin-care product page** | Skin-care product · 360–1180 | `/products/[handle]` (same route, beauty layout by category) | Everything on the product page, plus unit price, key facts, **Lab tested** block (lab, NABL cert no., report date, batch, test results, View full report PDF, "Check the batch no. on your pack"). |
| **Bag** | Bag · 360–1440 | `/cart` | Items grouped as **one package per seller** ("Package 1 · Sold by [Seller A], Kochi", arrival dates per package), "comes in N packages" note, brand, variant, returns line, quantity −/+ (up to 10), Move to wishlist, Remove, coupon, order summary with a delivery line per package, Total incl. GST and delivery, Checkout (sticky bar below 1024 px). Before an address, the PIN code checked on a product page (kept on the device) or typed in the summary previews delivery charges and dates; checkout prices from the address. Empty state links to Mike's picks and the wishlist. |
| **Checkout** | Checkout · 360–1440 | `/checkout?step=` | Checkout header (Back to bag, wordmark, Secure checkout); order summary beside the steps from 1024 px, a fold-out "Show order summary" above them below. The step shown comes from the bag on the server (`?step=` can only go back to a done step; an empty bag goes to `/cart`). Step 1 **Contact**: mobile number + one-time code (the same sign-in as the account, #173); a new number adds a name; the guest bag moves to the account; signed-in shoppers see "+91 … · verified". Step 2 **Delivery address** (#174): saved addresses as a radio list (the default or the bag's current one picked), "+ Add a new address" (the account address form; opens straight away with no saved address; a new one is picked), **Deliver here** copies the shopper's own saved address to the bag (delivery and billing) and checks every seller delivers to its PIN code ("We don't deliver to PIN code … yet. Choose another address."). Medusa's `POST /store/carts` and `/store/carts/:id` only take Indian addresses (state code, 6-digit PIN, +91 mobile, plain text); a GSTIN registered in the billing state is the only extra allowed, on the billing address. Step 3 **Delivery** (#175): one card per seller package (seller and city, arrival dates, items, delivery charge); **Continue to payment** adds Standard delivery (priced on the server). Step 4 **Payment**: "Billing address is the same as delivery address" (on by default), or a billing form with the name on the invoice, an optional **GSTIN** ("Add this to get a GST invoice your business can claim input tax credit on"; must be registered in the billing state) and the billing address; then the payment methods (#176): UPI, credit or debit card and net banking, all through Razorpay's own window (the backend creates the Razorpay order for the bag's current total; when Razorpay reports it paid, the order is placed only after the backend checks with Razorpay, retried a few times; one order per bag); **Cash on delivery** (#89) when the bag allows it ("₹49 fee · pay when it arrives"; choosing it adds a "Cash on delivery fee" line to the summary and the button reads **Place order ₹total**; choosing an online method takes the fee off), otherwise "Not available for this order" with the reasons (e.g. "Not available for Mundu. Pay online, or remove it to use cash on delivery.", "Cash on delivery is for orders up to ₹5,000."); the order confirmation then says "To pay on delivery"; in development only, a dashed "Test payment (development only)" (Medusa's manual provider, which the backend refuses in production). **Pay ₹total** (sticky bar below 1024 px), then the order confirmation. Step 2 **Delivery address** (saved addresses, + Add a new address, pincode check). Step 3 **Packages and payment**: arrival date and cost per package, payment methods UPI, card, net banking and **COD** (with fee, or "Not available for this order" and the reason), billing address with optional **GSTIN** and name on invoice, Pay / Place order. |
| **Checkout · billing differs, COD available** | CheckoutAlt · 393, 1440 | same | A variant of step 3. |
| **Order placed** | State · orderPlaced | `/order/[id]/confirmed` | (#177) "Thank you, [first name]." with Mike's sign-off: order number **SBM-1001** (the checkout's order group), who packs and ships it, tracking by SMS, expected delivery; one card per seller package (seller and city, arrival dates, items); amount paid; Track order and Continue shopping. Owner only (signed out: session expired; someone else's order: not found). Right after paying the order may not be grouped yet: it says so and asks again every 2 seconds for up to 30. |

### 1.3 Account (mobile + one-time code, no passwords)

```mermaid
flowchart LR
  A[Sign in · mobile number] -->|valid| B[Sign in · one-time code]
  A -->|bad number| Aerr[Wrong number error]
  B -->|existing customer| Hub[Account · Orders]
  B -->|first time| C[Sign up · first-time details]
  C --> Hub
  B -->|3 wrong codes| Wait[Wait 15 minutes]
  Hub --> Detail[Order detail and tracking]
  Hub --> Wish[Wishlist]
  Hub --> Addr[Addresses]
  Hub --> Prof[Profile and messages]
  Hub --> Out[Sign out · confirmation]
  Detail --> Ret[Return request]
```

| Screen | Canvas frames | Route | What happens |
|---|---|---|---|
| **Sign in · mobile number** | Acct-login | `/account` *(starter: `@login`)* | +91 mobile number, Send code. "New here? The same code creates your account." |
| **Sign in · wrong number** | Acct-loginerror | same | Inline error on the number. |
| **Sign in · one-time code** | Acct-otp | same | 6-digit code, Verify and continue, resend timer, Change number. After 3 tries: wait 15 minutes. |
| **Sign up · first-time details** | Acct-signup | same | Full name, optional email, consents, Create account. Birthday and sizes come later in Profile. |
| **Orders** | Acct-orders | `/account/orders?tab=&page=` | Built (#181, API `GET /store/v1/orders`): one card per checkout (order #SBM-1001, date, item count, total, **Order details**), then each seller package: photo, status badge (Order placed, Packed, Shipped, Out for delivery, Delivery attempt failed, Returning to seller, Returned to seller, We're sorting this out, Delivered, Return requested, Returned, Cancelled; Track while it is on its way), items, "Sold by [seller] · Arrives by [date]" / "Delivered [date] · Return until [date]", and Track / Return / Details (all open the detail until tracking #91 and returns #183 exist). Tabs All, In progress, Delivered, Returns (with counts) and Newer/Older pages of 20 are plain links. States: loading skeleton, "No orders yet." (Start shopping), an empty tab, error with Try again, session expired. |
| **Order detail and tracking** | Acct-detail | `/account/orders/details/[id]` | Built (#182, API `GET /store/v1/orders/:id`, owner only; someone else's order shows "not found"): ← All orders, "Order #SBM-1001", placed date, items and packages, total paid online / to pay on delivery, **Report a problem** (opens `/help/new` with this order chosen, #185), and the shopper's tickets about this order ("Your ticket #T-1001 · status", opening it in My tickets, #93). Per package: "Package 1 · [seller], [city]", courier and tracking number once it ships, status badge and timeline (Ordered, Packed by seller, Shipped, Delivered with times; expected dates before delivery; Ordered, Cancelled; with courier steps from #91: Out for delivery, Delivery attempt failed · reason, Returning to seller, Back with the seller, Lost or damaged in transit · we're sorting this out), items with "Return until [date]" / "Returnable within N days of delivery" / "Not returnable", **Track on courier site** when there is a tracking link, and **Download GST invoice** once it has shipped (#90: the seller's tax invoice as a PDF, through the storefront's own `/api/orders/[id]/packages/[packageId]/invoice`, owner only; before that a note that it appears once it ships). Delivery address and payment (items, delivery, COD fee, the courier cost of an earlier refused order (#271), discount, total). A refused package says whether its courier cost is due with the next order, paid or waived. **Cancel package** (#44): while placed, a confirm dialog with the reason (pick list, a note for Something else) cancels it at once and says what is refunded (online: back to the original payment method; COD: nothing to pay); once packed, **Ask to cancel** sends a request our team decides (the package shows "You asked us to cancel this package", or the team's note if refused); nothing once shipped. Cancelled packages say the reason and "Refund on the way" / "Refunded" with the amount (no refund time is promised). The orders list shows "Cancelled" or "Some items cancelled" on the order. **Return** (#183) on a delivered package while its window is open, with "Return until [date]"; then the return's step (Return approved, We're reviewing your return, Pickup scheduled, Picked up, Received by the seller, Refund on the way, Refunded on [date], Return not accepted · reason), the items and reasons, the refund amount and where it goes, and **Cancel return** until pickup. Items show "Not returnable once delivered (hygiene)" for skin and hair care. |
| **Return request** | Acct-return | `/account/orders/details/[id]/return/[packageId]` | Built (#183, API `GET …/return-options`, `POST …/returns`, photos through `/api/returns/photos`): ← Order #SBM-1001, "Return an item", "Returns go back to the seller who shipped the item. Return window closes on [date]." 1 · pick items (not returnable ones greyed with why; skin and hair care link to Report a problem); 2 · per item a reason, photos (required for damaged, different from photos, not as expected, wrong item, or when we ask for them; at least 2, up to 3, with previews and Remove) and an optional note; 3 · pickup from the delivery address or a saved one, pickup by the seller's courier, refund to the original method or (COD) a UPI ID, **what comes off the refund** for the reason picked (#267); packing rules. Request return / Request return for N items. States: not yours (not found), not returnable (reason and Back to order), inline errors, offline, sending, session expired, done (approved or under review). No pickup or refund time is promised until providers confirm them. After a rejection the order detail shows the reason and, once within 7 days, **Ask us to review** (#127, `POST /store/v1/returns/:id/appeal`). |
| **Wishlist** | Acct-wishlist | `/account/wishlist` | Saved products with price and Add to bag. |
| **Addresses** | Acct-addresses | `/account/addresses` *(starter)* | List, Default tag, Edit, Set as default, Remove, + Add address. |
| **Profile and messages** | Acct-profile | `/account/profile` *(starter)* | Name, verified mobile (Change number needs a new code), optional email, message preferences, **Download my data**, **Delete my account**. |
| **Sign out · confirmation** | Acct-signout | dialog | Option to sign out on other devices too. |

### 1.4 Help

| Screen | Canvas frames | Route | What happens |
|---|---|---|---|
| **Help centre** (built, #184) | Help-home | `/help` | Server-rendered. "How can we help?" search (`?q=`, every word must match; no answers: "No answers for …" with Report a problem and Browse topics; searches with no answer are counted for the admin). **Help with a recent order** (signed in: the two most recent orders with status, items, seller and date, Track / See order and Report a problem; signed out: a Sign in link). **Browse by topic** (Orders and delivery, Returns and refunds, Payments and COD, Account and sign-in, Lab reports and safety, Selling on Selected by Mike; `?topic=` lists that topic's questions). **Common questions** (open and close without JavaScript). **Still need help?** Raise a ticket (Report a problem), email and phone from brand settings, link to Contact. **Grievance officer** band (name, designation, email, phone, address from brand settings; 48 hours / one month; Write to the grievance officer) and the National Consumer Helpline (1915). Loading skeleton and error state. Questions are shopper help texts (admin → Help texts → Shop help centre), seeded once by the `sbm-shopper-help` migration script without overwriting edits or bringing back deleted ones. Reached from the footer (Help centre, Grievances) and the account's Help link. A **WhatsApp** card ("Chat on WhatsApp", wa.me link) shows only when brand settings have a WhatsApp number (`support_whatsapp`, admin → Settings → Brands, Indian mobile, validated); signed-in shoppers also get **View my tickets** (#93). |
| **Write to the grievance officer** (built, #47) | Help-home (grievance band) | `/help/grievance` | Anyone, signed in or not (Turnstile; 5 an hour per visitor, 3 a day per email). Name, email (the acknowledgement goes there), mobile (optional), which order (signed-in shoppers only, from their own recent orders; `?order=` preselects one of theirs), complaint (20+ characters). Inline errors on blur and submit plus "N things need fixing" summary; offline and signed-out notices. Confirmation: "We've got it. Reference GRV-1001", the email it was acknowledged to, reply-by (48 hours) and resolve-by (one month) dates, **Your copy** (EC-283: reference, time sent, contact details and the complaint as recorded, with Download my copy as a text file; made in the browser, guests included), and View my tickets when signed in (#93). The acknowledgement email goes out at once and repeats nothing from the form (no name, no complaint text): reference, date, resolve-by date, grievance officer's name and email, and where to get the copy. Admin → **Support tickets** (`/app/tickets`): tabs Everything / Grievances / Problems and Open / Overdue / Resolved / All, due dates with "overdue" in red, Mark as acknowledged, Resolve (note for the shopper required), internal note. Below the form: the grievance officer band, the National Consumer Helpline and who runs the shop (EC-282). |
| **How products are ordered** (built, EC-284) | Any list or search (beside Sort by), collections | `/how-products-are-ordered` | What decides each Sort by order, most important reason first, and that sellers can't pay for a higher place. Must match `ORDER` in `src/lib/store-listing.ts`. |
| **Contact** (built, EC-282) | Help-home | `/contact` | Ways to reach us (ticket, WhatsApp, email, phone), the grievance officer band, and **Who runs this shop**: legal name, head office, branches and website. All from admin → Settings → Brands, which warns there and in the brands list while a required detail is empty or still a placeholder. |
| **Report a problem** (built, #185) | Help-ticket | `/help/new` | Signed-in shoppers only (signed out: "Sign in to report a problem"; an ended session: the signed-out state). 1 · What's it about? (Delivery, Damaged or wrong item, Return or refund, Payment, Account, Something else); 2 · Which order? (their 20 most recent orders, or "Not about an order"; hidden for Account; `?order=` preselects one of theirs), then optionally which item ("The whole order", a whole package, or one item; loaded from the owner-only order detail); Describe the problem (20+ characters); Photos or screenshots (optional, up to 3, 10 MB each, previews with Remove; re-encoded and stored privately, only support sees them); How should we reply? (SMS, WhatsApp, Email; email needs a confirmed email on the account); Send to support. Turnstile; 10 an hour per account. Confirmation: "We've got it. Ticket #T-1001", reply channel and My tickets, **View my tickets** (opens the ticket) and Your orders (#93). Admin sees it under **Support tickets** with topic, order, package and item, and can download the photos. The reply time is not shown yet (no support reply-time target decided). |
| **Report a problem · errors** (built, #185) | Help-ticketerror | same | "N things need fixing" summary linked to each field plus inline errors (topic, order, description, photos, reply channel), which clear as each is fixed; offline, signed-out and server errors shown inline. |
| **My tickets** (built, #186) | Help-tickets | `/help/tickets`, `/help/tickets/[id]` | Signed-in shopper only (signed out: "Sign in to see your tickets"; none yet: "No tickets yet." with Report a problem). Their own problems and the grievances they sent while signed in, latest activity first (20 a page); desktop: list on the left, thread beside it; phones and tablets: list above. Each ticket: "#T-1001 · status" (Received, With our team, Waiting for you, Resolved, With the grievance officer), subject and order, acknowledged and resolve-by dates (grievances), then the thread: their description and replies ("You") and our team's ("Support"), with "N photos attached". Open tickets: **Reply** (text and up to 3 photos), **Mark as solved**, **Escalate to the grievance officer** (problems only; asks what's still wrong, opens a linked GRV- grievance with the 48-hour / one-month dates and the acknowledgement email, and the problem then shows "Now with the grievance officer as #GRV-…"). Resolved: "Was this sorted out?" Yes / **No, reopen** (within 7 days; after that "Report it again"). Someone else's ticket shows as not found. When our team replies, the shopper gets a "There's a reply on your ticket" email at their confirmed email, with a link and never the reply text. Admin → Support tickets shows the thread, photos per message and **Send reply**, plus a "Waiting for shopper" tab. |

### 1.5 System states

Each one is designed at 393 and 1440 and is built once as a shared component (board #82).

| State | Canvas frame | Used when |
|---|---|---|
| Empty bag | State-emptyCart | Bag has no items |
| Empty wishlist | State-emptyWishlist | Wishlist has no items |
| No orders yet | State-noOrders | Account has no orders |
| No results | State-noResults | Search finds nothing. Offers suggestions, **Request a product** and Mike's picks. |
| Loading | State-skeletonGrid, State-skeletonProduct | Grid and product skeletons |
| Slow network | State-slow | Request is taking long. Offers Retry. |
| Offline | State-offline | No connection |
| Form validation | State-formErrors | Error summary ("2 things need fixing") plus inline errors, e.g. checkout address and undeliverable pincode |
| Permission denied | State-noAccess | 403 |
| Not found | State-notfound | 404 |
| Unavailable | State-unavailable | Product or page no longer available |
| Session expired | State-sessionExpired | Signed out after 30 minutes idle. Bag and wishlist are kept. |
| Order placed | State-orderPlaced | Success |

### 1.6 Pages without a canvas frame

Terms, privacy, refund, shipping and returns policies (starter has `/terms`, `/privacy`, `/returns`, `/shipping`), Contact, "How Mike selects", and the newsletter confirmation. They use the shared layout.

---

## 2. Seller Centre

Separate app area for verified sellers (Seller S1–S5). Mobile-first: side nav on desktop, tab bar on phone. Login with two-step verification.

### 2.1 Onboarding and approval

```mermaid
flowchart LR
  S1[1 · Business] --> S2[2 · Pickup address] --> S3[3 · Bank] --> S4[4 · Documents] --> S5[5 · Agreement]
  S5 --> R[Application under review]
  R -->|docs need fixing| S4
  R --> D[Documents check] --> M[Mike reviews sample products] --> L[Agreement and go live]
  L --> Dash[Dashboard]
```

- **Save and finish later** on every step. The application continues where it stopped.
- Step 1: the seller enters business details, **GSTIN and PAN**. Step 3: bank details. At launch these are **verified manually** by Irshad (in person or by call) and marked in the admin queue; automatic GSTIN/PAN lookup and the ₹1 penny drop come later (decided 12 Dec 2026). Step 4 uploads are encrypted, PDF or photo up to 10 MB, and seen only by the onboarding team.
- **Application under review** shows application number, steps, expected time (3–5 working days) and requests from our team (e.g. "re-upload your licence, the photo is blurry"). Updates go by WhatsApp and email.

### 2.2 Screens

| Screen | Canvas frames | What happens |
|---|---|---|
| **Seller sign-up** (steps 1–5) | Seller-apply, Seller-business, Seller-bank, Seller-documents | As above. |
| **Application under review** | Seller-review | Status of each check. |
| **Dashboard** | Seller-dashboard | Greeting, today's numbers, + Add product, **Needs your attention** (orders to accept, returns to review, batches to update), Your standards (dispatch, cancellation rules), next payout. | Built (#107): `/seller/dashboard`; approved sellers land here after sign-in, applicants go to their application. The numbers are products by review status; the list covers an agreement to re-sign, new orders to accept, orders to ship (#113), listings sent back, low stock, live products with no packed weight or size (#207) and drafts; an Orders panel counts new, to pack and ready to ship; returns, payouts and standards show a "coming soon" note. Side nav from 1024 px; below that a bottom tab bar (Home, Orders, Products, Returns, More). Unbuilt sections show a "Coming soon" state.
| **Products** (built, #108) | Seller-products | `/seller/products`: tabs (All, Live, Pending review, Sent back, Drafts, Inactive) with counts, search by name or SKU (debounced), a row per product and a sub-row per size with stock and price edited in place (Enter or leaving the box saves), MRP, "You get" after fees. Under each variant, its packed weight and size with Edit, or "Package weight or size missing" with Add (#207); saving needs no new review, and it is locked while waiting for review. A price change over 30% on a live product asks first, then goes to Mike. Take off sale / Send for review / Turn on. Cards on phones and tablets. |
| **Add product** (built, #109) | Seller-addproduct | `/seller/products/new`: 1 category (chips) → 2 basics (name, brand, HSN, description, why Mike might pick it) → 3 variants (axes from the category's set: size, colour or pack size; price with "You get ₹X" as it is typed (#120), MRP, stock, packed weight in g and size in cm per row; a new row copies the last one's package size; needed to send to Mike, optional in a draft, #207) → 4 details (the set's other fields; required ones needed before review) → 5 label details (Legal Metrology, prefilled from the seller's business and grievance contact; warranty terms or "No warranty", needed to send to Mike, EC-285) → 6 lab report (skin and hair care only) → photos (1+, 5 recommended) → returns note. Save draft or Send to Mike. Errors show inline and in a summary, and clear as fields are fixed. If a later step fails, the draft is kept and the products list says what to fix. |
| **Stock by batch** (built, #110) | Seller-batches | `/seller/products/:id/batches` (skin and hair care): total, on sale, held back; batches earliest expiry first with made, best before, shelf life left, units (edited in place), status (Shipping now / Next in line / Off sale / Expired / Recalled) and Recall; add a batch. The products table shows "Stock by batch" and its stock is read-only. |
| **Products** | Seller-products | Status tabs, stock and price edited in place ("MRP · You get ₹X"), Bulk upload, + Add product. A price change over 30% goes back to Mike. |
| **Add product** | Seller-addproduct | 1 · Category; 2 · Basics; 3 · category attributes and variants; 4 · lab report and label (skin and hair care: one report per batch, ingredient list); photo rules; COD request; **Save draft** or **Send to Mike for review**. |
| **Stock by batch** | Seller-batches | Batches per variant with expiry, Add batch, Upload lab report. First-expiry ships first; under 6 months left goes off sale on its own. |
| **Orders to accept and pack** | Seller-orders | Queue of new orders. Unaccepted orders cancel after 2 working hours. Built (#113): `/seller/orders` with tabs New, To pack, Ready to ship, Shipped, Returns and Cancelled (with counts), Accept, and Can't fulfil with a reason the shopper sees; accepted orders open Pack and ship. |
| **Pack and ship** | Seller-ship | 1 · what's in the box (SBM pouch and tag code per item); 2 · packed size and weight (volumetric worked out live); 3 · how it ships: platform courier or self-ship with a **required** tracking number; what you earn; Print label and invoice. Built (#115): `/seller/orders/[id]`. **Mark as packed** (sizes start from the products' saved ones), then **Print label and invoice** (one PDF) and, for self-ship, courier + tracking number → **Mark shipped**. The box and method can be corrected until it ships. The shopper's address and phone show only from packing until delivery. Cash on delivery can't be self-shipped. With platform shipping the next step is **Choose a courier** (EC-309): couriers that take the box, with price, days and rating, cheapest first, then **Book**; the tracking number shows on the page and the label, and the status moves by itself. Where no courier service is set up, our team books by hand. Pouch tag codes come with #118. |
| **Return review** | Seller-returnreview | Customer reason and photos, customer history and return risk, decision with a reason the customer sees. Rejected returns go to our team for a second look. Built (#127): `/seller/returns` (To answer, In progress, Closed, with counts) and `/seller/returns/[id]`: approve, or reject with a reason, within 24 hours (else our team decides). Offering an exchange isn't built: its money rules aren't decided. |
| **Return claim** | Seller-claim | For a refunded return that came back wrong: reason, evidence, **tag code sent vs tag code returned** (batch for beauty), description. Must be filed within 7 days; decided within 5 working days. |
| **Payouts and tax** | Seller-payouts | Next payout (7 days after delivery), on hold, past payouts with statements, monthly **tax documents** (fee invoice, TCS, GSTR-1 data) by month. Built: next payout, on hold and past payouts with a CSV statement per payout (#121), the month's fee invoice and credit notes as PDF (#123), and (#124) the GSTR-1 reports, one CSV per table, by month (last month first), with due dates and a warning when an item has no HSN code. |
| **Performance** | Seller-performance | Account health and each metric against its target, what happens if a number slips (warning → restricted → paused), appeals. Built (#129): `/seller/performance`, also "Your standards" on the dashboard. Our team works from admin → Seller health: sellers with a step, appeals to answer, acting by hand, targets. |
| **Settings** | Seller-settings | Working days, order cut-off, time to pack, holidays (own plus platform-wide), **vacation mode**, default shipping and pickup address. Also profile, bank, GST and notification settings. Built (#116, #131): `/seller/settings` with tabs Business, Bank, Shipping and schedule (default), Notifications, Login and security (`?tab=`). Bank and business changes are checked by our team first (admin → Seller changes) and show "Being checked" with Cancel; a bank change says until when payouts are on hold. Login has change password and Close your seller account, which lists what is still open. |

### 2.3 Order lifecycle (seller and shopper view)

```mermaid
stateDiagram-v2
  [*] --> Placed: payment captured / COD confirmed
  Placed --> Accepted: seller accepts (within 2 working hours)
  Placed --> Cancelled: not accepted in time / shopper cancels
  Accepted --> Packed: pack and ship
  Packed --> Shipped: tracking number added
  Shipped --> Delivered
  Shipped --> RTO: failed delivery, returned to origin
  Delivered --> ReturnRequested: within return window
  ReturnRequested --> ReturnApproved: seller approves
  ReturnRequested --> ReturnRejected: seller rejects → team review
  ReturnApproved --> Refunded: item received and checked
  Refunded --> Claim: seller disputes the returned item
  Delivered --> [*]
```

Each package (one per seller) moves through this on its own. An order is complete when every package is.

---

## 3. Admin (Mike and ops)

No canvas frames yet. These are built on the Medusa admin, with custom routes and widgets in `apps/backend/src/admin/`.

| Area | What happens | Sprint |
|---|---|---|
| **Seller verification queue** | Review applications. Mark GSTIN, PAN, bank account and each document **verified or rejected with a note** (manual at launch; automatic results appear here when added). Approve, ask for a fix, or reject (the account closes; the reason is emailed). Approval needs every required check verified. Built as **Seller applications** (`/app/seller-applications`, EC-260). | Seller S1 |
| **Product review** (for Mike) | Pending listings: approve to Live, or send back with a reason. Price changes over 30% come back here. Set curation fields (Mike's pick badge, Why Mike picked it, Pairs well with). | Seller S1, Sprint 2 |
| **Catalogue** | Products, categories, collections, attribute sets, price lists, promotions and coupons (Medusa core). | Sprint 2 |
| **Orders** | Order list and detail with packages per seller, status updates, cancellations, refunds. | Sprint 5 |
| **GST invoice** (order page side panel, #90) | The package's invoice (number, date, total and GST, place of supply, buyer GSTIN, Download PDF) and its credit notes; **Issue invoice now** when it couldn't be issued at shipping (e.g. the seller's GSTIN was missing). Issued invoices never change. | Sprint 5 (built) |
| **Shipping** (order page panel, #91) | On each seller order: **Mark shipped** with courier, AWB and https tracking link (the shopper gets the shipped email); then only the next allowed steps: Out for delivery, Delivered, Delivery failed (reason from a list), Send back to seller (RTO), Back with the seller, Lost or Damaged in transit, each with an optional team note; the delivery event log below. Medusa's own mark shipped / delivered is refused on grouped orders. | Sprint 5 (built) |
| **Returns** | Return-abuse flags, rejected returns for a second look, seller claims. | Sprint 5, Seller S5 |
| **Shipping rules** | Settings → Brands → Delivery charges: rate card, PIN codes we don't deliver to, **No cash on delivery** and **Couriers to avoid** by PIN code or prefix, and **Parcels sent back** (RTO rate per PIN code over 90 days, high ones marked, with Turn off cash on delivery) (built in #117). Platform holidays: Settings → Brands → Holidays (#116). | Seller S3 |
| **Fees and payouts** | **Seller fees** (`/app/seller-fees`, built in #119): commission and fixed fee for all categories or one category, by price band; start now or on a date; every version kept; planned ones can be removed. **Money rules** (`/app/money-rules`, #266): who pays for coupons, the most we pay, the minimum bag for influencer codes; versioned the same way. Each promotion's page has **Who pays for this coupon**, to set its own share and minimum. **Refused orders** (`/app/refused-orders`, #271): what each refused cash on delivery package cost, whether the shopper has paid it, and Waive; the switch to charge it on the next order is in Money rules. Then payout runs, fee invoices, TCS and GSTR reports. | Seller S4 **Seller payouts** (`/app/payouts`, #121): payouts to pay, sent, failed and paid, with the statement; record a payment, adjust a seller's balance, run the nightly run now. It moves no money. **Fee invoices** (`/app/fee-invoices`, #123): every monthly invoice and credit note as PDF; credit part of an invoice. **Order profit** (`/app/order-profit`, #203): profit or loss per seller order or checkout with every line, filters for losses, seller, category and period, and totals. |
| **Seller health** | Metrics, warnings, restrictions, appeals, repeat-account flags. | Seller S5 |
| **Help content** | Help tips, per-page FAQs, announcements. Stored centrally so Malayalam can be added later. | Seller S2 |
| **Support** | Tickets, escalations to the grievance officer. | Sprint 5 |
| **Shop categories** (Products → Shop categories, `/app/shop-categories`) | The main categories (Women, Men, Hair and skin) with their sub-categories under them, each with its live product count, whether shoppers see it now and why not, and a Show switch (EC-334). Off takes it out of the top bar, phone menu and homepage tiles; a main category takes everything under it along. Its products stay on sale, and shoppers still find the category in the search filter and the footer (EC-339). Footwear, Bags and Accessories have one row and one switch each, with the main categories they show under (EC-343). | #295 (built) |
| **Audit trail** (`/app/audit-trail`) | Admin actions, price changes (old and new price) and refunds, newest first, with who, when and the name of the changed item. Switches and numbers in shop categories, brand settings, a seller's cash on delivery and product curation show the value before and after. Tabs per kind, search by the ID of the item or person, date range, details in a side panel. Read-only. | Sprint 6 (built) |

Admin users sign in with email, password and a 6-digit code from an authenticator app (#37). A team member without two-step sign-in sees "Access denied" on every page until they open Settings → Profile → Two-factor authentication, scan the QR code, enter a code and save the recovery codes; the login page and Profile say so. After turning it on they sign in again, this time with the code ("Use a recovery code" if the phone is lost). Cloudflare Access is added on top when deployed.

---

## 4. Affiliates (Phase 2, designed but not in MVP)

The canvas already has the affiliate programme: landing page, sign-up (5 steps), log in, onboarding (channels), application under review, dashboard, links and codes, payouts. It is listed here so the routes and auth are planned for, but it is built after the seller side.

### Shop header and footer (built, #142)

Announcement bar on the band (brand settings `announcement`, else the return window). Sticky header: from 1024 px "All products" (`/store`, always there, EC-335) and the main categories (the name opens its page; the sub-categories drop down on hover or with the arrow button), wordmark and search, account, wishlist and bag (item count); 1024–1365 px wordmark left and categories centred, from 1366 px categories left and wordmark centred. Below 1024 px: menu, wordmark, search and bag; the menu lists "All products" and every main category with its sub-categories (the page behind is dimmed; a tap outside, Escape or the button closes it) plus Account, Wishlist and Track order (Escape closes). Categories come from `GET /store/v1/shop-categories` (#295): a top-level category shows only while shoppers can see a product in it or a sub-category, and only if it isn't hidden in admin → **Shop categories**. Footwear, bags and accessories are shared (EC-343): not in the top bar, but in the lists of Women and Men while a product suits them, and the link opens the category with the "Suitable for" filter on; admin can hide one under Women and keep it under Men (EC-348). The header takes the first six, in the order of Medusa's Categories page (EC-349; **Shop categories** links to it), and shows only those that fit beside the wordmark (EC-342); the phone menu and footer list all of them, and the footer always starts with Shop everything. Footer: promise, Shop / Help / Sell / Legal links, customer care, grievance officer (with designation and phone) and **Who runs this shop** (legal name, head office, EC-282) from brand settings; an empty detail is left out.

### Homepage (built, #143)

Server-rendered, revalidated every 60 s. Sections: hero (text + "Shop new in"; the photo is a placeholder until the homepage content editor, #94), category tiles (the header's categories; from two up, filling the row), Mike's picks (`/store/v1/products?mikes_pick=true`, 4), Meet Mike (dark band), New in (newest, without the picks), brands (`/store/v1/brands`), promises row. At most two dark bands (announcement + Meet Mike). Each section hides itself when it has nothing to show. The weekly-picks newsletter form comes with #94. The demo seed marks four Mike's picks.

### Category page and Shop everything (built, #144)

`/categories/:handle` and `/store` share one layout (`@modules/catalogue/listing`): breadcrumb (with parent categories), kicker "Shop · N products", title, intro (the category description), a main category's sub-categories as links (EC-334), count, sort (Mike's order, Newest first, Price low to high, Price high to low), the #152 grid, "Showing N of M" with a progress line and Load more (20 per page). State lives in the URL (`?sort=…&page=…`), so a shared link rebuilds the same list; Load more is a link (works without JavaScript) and pages 1..N are fetched in parallel. Loading skeleton, friendly error with retry, empty category state, 404 for unknown categories. The filter panel and phone filter sheet (#145) go in the left column.

### Filters (built, #145)

Left column from 1024 px; below that a "Filter (n)" button opens a full-height sheet (Escape or "Show N products" closes it; Clear all). Shared filters always show: Price (four ranges, one at a time), Highlights (Mike's picks, On sale), Brand (brands with products in this category, when any). Then the category's own filters from `GET /store/v1/product-categories/:id/filters` (select, multi-select and yes/no attributes marked filterable; sizes match variant options). Every choice updates the URL (`price=…`, `mikes_pick=true`, `on_sale=true`, `brand=…`, `attr[size]=M`) and resets to page 1; active filters show as removable chips with Clear all; Load more keeps them. No matches → "Nothing matches these filters" with Clear all. Option counts are not shown yet (needs facet counts from the listing API).

### Search (built, #146)

`/search` uses the category layout with a search box under the title: results update 400 ms after typing stops (`router.replace`, focus stays in the box; no loading screen swap). Needs 2+ characters; every word must be in the name, subtitle, description, brand or a category (`GET /store/v1/products?q=`, `backend/src/lib/store-search.ts`, EC-337); a word no product has is corrected to the closest one in the shop; in Mike's order, products with the words in their name come first. Filters: a Category choice (one at a time) plus the shared filters; a category's own filters (size, type…) appear only once a category is picked. Query, category, filters, sort and page are all in the URL. Empty query → "What are you looking for?"; no results → "Nothing for \"…\" yet" with a link to Mike's picks (the full no-results page with suggestions and request-a-product is #147).

### No results (built, #147)

A search with no results and no filters shows the kit's `NoResultsState` (heading level 2 inside the page): "Nothing for \"…\" yet.", Try: the header categories, Request a product (goes to Contact until the request form, #95) and Browse everything, then "Meanwhile, Mike's picks" (4 cards). With filters on, it stays "Nothing matches these filters" with Clear all. State panels take `headingLevel` (1 or 2) so a page never has two h1s.

### Product page: photos, price, options, add to bag (built, #148)

`/products/:handle` (static, revalidated every 60 s): breadcrumb with the category, photo gallery (loaded with `next/dynamic`; thumbnails + large 4:5 photo from 1024 px, swipe with dots below), brand, title, price for the chosen variant (a sale shows the old price struck through, which is the lowest price in the 30 days before the sale (#280), or no old price when that isn't higher; "From ₹…" until options are chosen when prices differ), "Inclusive of all taxes", one button group per option (size, colour…; out-of-stock values struck through; single-value options pre-chosen), "Only N left" (3 or fewer, from `/store/v1/products/:id/curation`). Add to bag needs every option ("Pick a size first."), updates optimistically ("Added to bag") and rolls back with a message on failure. Once added, the **mini-cart drawer** (#172) slides in from the right: the bag's lines, item total incl. GST, "View bag and check out" and "Continue shopping"; it traps focus, closes on Escape or a click outside, and returns focus. Below 1024 px the price and button also sit in a sticky bar at the bottom. The header bag count is read in the browser after load (`getBagCount`) and refreshes on add, so cached pages show the visitor's own bag. Why Mike picked it, details, seller and pairs well with are #149; the beauty layout and lab report are #151; pincode check is #150.

### Product page: why Mike picked it, details, seller, pairs well with (built, #149)

Under the buy box: "Why Mike picked it" with Mike's signature (when set), a promises row (Hand-picked by Mike; returnable within the brand's window or not returnable; ships in N days), "Sold and shipped by <seller>, <city>", then open/close panels: Details (description and the category's attribute values, open by default), Size and fit (note and size guide table; the "Size guide" link next to the size buttons opens it), Returns, Seller details (#281: business name and type, registered or not, GSTIN, MSME number, address, customer care phone and email, complaints contact, website as plain text; only what the seller has; the same list is on each package of an order and in Seller Centre › Settings › Business › "What shoppers see about you", where the owner changes the contact, website and MSME number at once), and Label details (generic name, net quantity, MRP, manufacturer/packer/importer, country of origin, month of manufacture, dimensions, customer care; required online by the Legal Metrology rules, hidden until the seller adds them). Below the page, "Pairs well with" shows up to 4 product cards chosen by the admin.

### Product page: skin and hair care (built, #151)

When the product's category needs a lab report (`layout: "beauty"` from `/store/v1/products/:id/curation`), the page adds key facts under the title (skin or hair type, net quantity, best before from the batch that ships next, lab report batch), the unit sale price next to "Inclusive of all taxes" (per g/ml below 1 kg/l, per kg/l above; single-size products), and a "Lab tested" block: lab, NABL certificate, report date, batch, the key results the seller copied from the report, "View full report (PDF)" (opened through the storefront's `/api/products/:id/lab-report`, which adds the publishable key) and "Check the batch no. on your pack". Return wording changes to "unopened, seal intact". Sellers add up to 10 key results in the lab report section of Add product.

### Seller Centre: bulk product upload (built, #111)

Products → Bulk upload (`/seller/products/import`). The seller chooses a category and downloads its CSV template (columns from the category's attribute set: product_ref, title, description, brand, hs_code, pick_note, the option columns such as Size and Colour, sku, price, mrp, stock, the optional weight_g, length_cm, width_cm and height_cm (#207), the attribute columns, then the legal label columns, with an optional warranty column at the end (EC-285)). "What goes in each column" lists the allowed values. Uploading the file checks every row first: the page says how many products are ready and lists each bad row with its line number and what to fix. "Import N products" creates the good ones as drafts (with brand, details and legal label); the seller then adds photos (and batches or lab report where the category needs them) and sends each for review. Limits: 1 MB, 500 rows, 100 products per file; 20 uploads an hour.

### Seller Centre: help tips and page FAQs (built, #112)

All seller help text lives in one admin-editable store (admin → Help texts, `/app/help`); a change shows on the seller's next page load, no deploy. Two kinds: **tips**, the short text behind a "?" next to a field (keys such as `hsn`, `mrp`, `net_quantity`, `nabl`, `batch`, `pick_note`, `tcs`, `rto`, `fee`), and **questions** tagged with the Seller Centre pages they show on. The add-product form shows tips beside HSN, why Mike might pick it, MRP, net quantity, NABL certificate and batch number. Dashboard, Products, Add product, Bulk upload and Batches end with "Questions about this page" and a "Still need help?" link. Seller Centre → Help (`/seller/help`) has search (every word must match), all questions by topic and the seller support email. The admin's "What sellers look for" tab shows the most-opened questions and searches that found nothing. Each text has a language (English now; Malayalam rows fall back to English where missing). Starter text is added by the `sbm-seller-help` migration script without overwriting edits.

### Homepage content and weekly picks newsletter (built, #94)

The homepage words and photos (top section label, heading, text, button and link, photo; Mike's picks and New in headings; Meet Mike heading, text and photo) are edited in admin → Settings → Brands → Homepage, no deploy; empty fields keep the default copy. Photo links must be https. The homepage and Meet Mike link to **How Mike selects** (`/how-mike-selects`): seller verification, Mike's review, lab-tested beauty, fresh batches, own brand names, clear prices and returns. **Weekly picks** sign-up sits above the promises row: email + Turnstile, then "Almost done: we've emailed a link". Double opt-in: the email has Confirm and Unsubscribe links; both open a page where the shopper presses a button (opening the link alone does nothing, so mail scanners can't sign anyone up or out). The sign-up reply is the same for known and new emails; links are stored only as hashes and blanked in the notification log. No daily sale emails go to this list. Sending the weekly email itself is a later card.

### Request a product (built, #95)

Search with no results → "Request a product" opens `/request-a-product?q=<search>` with the search filled in: what they're looking for (required), anything else (optional), email (optional, only to tell them if it's added) and Turnstile. After sending: "Thanks. Mike will look for …" and Keep shopping. Requests are listed in admin → Product requests (newest first, tabs by status: New, Looked at, Added to the shop, Not for us), where the team sets the status and adds a private note.

### Shopper sign-in: mobile number + one-time code (built, #33)

`/account` when signed out: **Mobile number** (+91, 10 digits) with Turnstile → **Send code** → **Enter the code** (6 digits, resend timer 30 s, Change number; 3 wrong codes lock the number for 15 minutes; past 10 codes a day for one number: "Too many codes for this number today. Please try again tomorrow."; when the hourly cap on all codes is reached, only numbers with an account get codes, and new numbers see the usual screen without a code until the hour is up) → a known number is signed in; a new number gets **A little about you**: full name, email (optional; kept as unconfirmed until the shopper confirms it, a later account card), I'm 18 or older, agreement to Terms and Privacy (recorded with the time), WhatsApp order updates (optional) → **Create account**. No passwords. The session token is in the HTTP-only `_medusa_jwt` cookie and the guest bag moves to the account. Codes are sent through a sender interface (`OTP_PROVIDER`); only the development sender exists today (codes go to the local mail catcher; it runs only in development and tests). A real SMS (needs DLT registration) or WhatsApp sender is its own card.

**Account hub** (#161): signed in, `/account` opens Orders. Desktop: a side nav with "Hi, {first name}", the mobile number and Orders, Wishlist, Addresses, Profile, Help (the help centre, #184), Sign out; phones and tablets: the same links as tabs that scroll sideways. A session that no longer works (expired, signed out elsewhere, account deleted) shows "You've been signed out." with **Sign in again** (clears the old session) and Keep browsing.

**Pay online** (#41; designed step 3 is #176): at the payment step "UPI, cards and net banking" (Razorpay) → **Pay now** opens Razorpay's window; after paying, the order is placed and the confirmation shows. Closed window: nothing happens, pay again when ready. Payment failed: "Payment didn't go through: {reason}" and pay again. Paid but not yet confirmed by Razorpay: "We're still confirming your payment… Don't pay again." (the webhook places the order).

**Bag across devices** (#79): signing in keeps what was in the bag and adds it to the bag saved on the account, so the same bag shows on every device; signing out leaves the account bag saved. At most 10 of one item ("You can have up to 10 of one item in your bag.") and 30 different items ("Your bag can hold up to 30 different items. Remove one to add this.").

**Check delivery** (#87 API, #150 UI): on the product page under "Why Mike picked it", a PIN code box with **Check**. Deliverable: "Arrives 24–29 Dec to 560034." (or "Arrives by Thu, 24 Dec" when the earliest and latest are the same day; across months "Arrives 30 Dec – 2 Jan"). Not deliverable: "We don't deliver to 744101 yet." A malformed code: "Enter a 6-digit PIN code." inline; offline and too many checks have their own messages. The last PIN code checked is kept on the device (localStorage) and checked again on the next product page.

**Wishlist** (#165, API #86): a heart on every product card and next to Add to bag on the product page fills when saved (optimistic; saved by product, not size). Signed out, the heart goes to sign-in and the product is saved right after, back on the page they were on. `/wishlist` (also in the account nav): saved products newest first with **Move to bag** (opens the product page to pick a size; adding it to the bag takes it off the wishlist); empty: "Nothing saved yet"; signed out: "Save the pieces you love" with Sign in. In the bag, **Move to wishlist** saves the product and takes the line out. Stock notes and "Notify me" on wishlist cards come later.

**Addresses** (#164, Account › Addresses): cards with a label (Home, Work…), a **Default** tag, name and mobile, the address; **Edit**, **Set as default**, **Remove** ("Remove this address?" Yes, remove / Keep). **+ Add address** opens the form (label, first and last name, +91 mobile, house street and area, landmark, city, PIN code, state, "Use as my default address") with an error summary and inline errors. Indian addresses only, up to 20 per account. No addresses yet: "No saved addresses yet" with Add an address.

**Profile** (#162, Account › Profile): Personal details (full name; mobile number marked Verified with **Change number (needs a new code)**: first a code to the current number ("to check it's you"; no longer have it → contact us), then the new number → Send code → its code → Change number, which signs out every other device, keeps this one signed in and texts the old number that it was changed; a number already linked to another account is refused after its code; optional email with **Send code** → the 6-digit code from the email → **Confirm email** ("Confirmed: receipts and invoices go here"; an email another account uses is refused after its code); optional birthday; optional sizes for tops, bottoms and shoes) and **Save changes**. **Messages from us**: Order updates (always on) with "Send first on WhatsApp / SMS" (#92; the other is the fallback; the first choice comes from sign-up's "order updates on WhatsApp too"), Mike's picks weekly and Sales and offers as switches that save at once (off by default; turning one on records the consent time, off the withdrawal). If the choices can't be loaded, a note says order updates still arrive. Then Your data. Order updates by WhatsApp / SMS (#92) go to the verified mobile for: order placed, shipped (courier and tracking link), out for delivery, delivery failed (the reason in plain words), delivered, cancelled, return requested, approved, pickup booked, received and refunded; each links to the order page. Admin → customer page → **Messages sent** lists them (time, template, channel and fallback, last 4 digits, status), never the text.

**Sign out** (#166): Sign out in the account nav opens "Sign out?" (bag, wishlist and orders stay saved; a new code is needed to sign in) with **Also sign out on my other devices**, **Sign out** and **Stay signed in**. Signing out on purpose shows the normal sign-in page. It also ends the session on the server. **Idle sign-out:** 30 minutes without a page visit ends the session; the account then shows "You've been signed out." The bag stays (it lives on the server).

**Where you're signed in** (Account › Profile, #206): each device ("Chrome on Android"), "This device" or when it was last used, and **Sign out** per device. An account can be signed in on 5 devices (admin → Settings → Brands → Devices per shopper, 1 to 20); signing in on one more signs the oldest one out, which then shows "You've been signed out."

**Your data** (Settings → Profile, #39): **Download my data** saves a JSON file of everything held about the account (profile, consents, addresses, orders, sign-ups). **Delete my account** explains what goes and what stays (orders kept for tax law with invoice details only), then **Send code** texts a code to the account's number; entering it and **Delete permanently** erases the account at once, signs the shopper out on this device and shows "Your account has been deleted." with Continue shopping. With orders in progress: "You have orders in progress. You can delete your account once they're complete." The same number can sign up again later as a new account.

