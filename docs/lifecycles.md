# Lifecycles

Every status an order, package, delivery, payment, return, refund, claim and stock unit can be in: who moves it, which moves are allowed, what shoppers and sellers see, and how it maps to Medusa's own statuses. Board #188.

Related: [app-flow.md](app-flow.md) (screens), [backend-schema.md](backend-schema.md) (tables), [PRD.md](PRD.md) §5 (rules), ADR-003 (provider-neutral integrations).

> **Open points are marked ⚑.** Who pays on incomplete packages and the return/claim rules were decided on 12 Dec 2026 (§4.1, §6, §8). Fee and shipping *amounts* still come from D3 seller fee model and D4 delivery charge model. Timers marked *default* are configurable per brand.

---

## 0. How statuses are stored

- **Money and stock stay in Medusa.** Order, payment, fulfilment, return and inventory statuses use Medusa's own fields, so totals, refunds and reservations stay correct.
- **Marketplace steps Medusa doesn't have** (seller accepted, NDR, RTO, claim, batch off-sale) live in our own fields: a `package_status` and timestamps per package, a normalised `shipment_event` log from shipping providers, and the `claim` and `batch` models.
- **One package = one seller's Medusa order** (ADR-004, decided 12 Dec 2026). A checkout with items from several sellers creates one Medusa order per seller, all linked to one **order group** that holds the shopper-facing order number and the single payment. Example: checkout SBM-1001 → order SBM-1001-A (Seller A, saree) and SBM-1001-B (Seller B, serum). Each seller order uses Medusa's own statuses, refunds and returns.
- **Every change is an event** (`package.accepted`, `return.received`…) written to the audit log and used for notifications. Moves not listed as allowed are rejected.
- **Wording:** shoppers and sellers see the labels in the tables, never the internal codes.

---

## 1. Order group (what the shopper bought in one checkout)

The shopper sees one order (the **order group**, e.g. SBM-1001). Its status is **worked out from its seller orders**; nothing sets it directly. Each seller order is a normal Medusa order whose own `order.status` is shown in the last column.

| Group status | When | Shopper sees | Each seller order (`order.status`) |
|---|---|---|---|
| `placed` | Payment captured, or COD order confirmed | Order placed | `pending` |
| `in_progress` | At least one package accepted, none finished | In progress | `pending` |
| `completed` | Every package is delivered, cancelled or returned and the return window has closed | Completed | `completed` |
| `cancelled` | Every package cancelled before shipping | Cancelled | `canceled` |
| `partially_cancelled` | Some packages cancelled, the rest still going | Some items cancelled | `pending` |

A checkout whose payment needs another step (e.g. a failed UPI capture) has no seller orders yet; nothing is shown as placed until the payment is confirmed.

---

## 2. Package (one seller's order)

```mermaid
stateDiagram-v2
  [*] --> placed
  placed --> accepted: seller accepts
  placed --> cancelled: shopper cancels / seller can't fulfil / not accepted in time
  accepted --> ready_to_ship: packed, label created
  accepted --> cancelled: shopper cancels / seller can't fulfil
  ready_to_ship --> shipped: courier picks up
  ready_to_ship --> cancelled: seller can't fulfil (rare, penalised)
  shipped --> out_for_delivery
  out_for_delivery --> delivered
  out_for_delivery --> delivery_failed: NDR (not home, refused, wrong address)
  delivery_failed --> out_for_delivery: re-attempt
  delivery_failed --> rto: attempts used up / shopper refused
  shipped --> lost_or_damaged: courier reports loss or damage
  rto --> rto_delivered: back at the seller
  shipped --> delivered: courier skipped scans (its updates only)
  shipped --> delivery_failed: courier skipped scans (its updates only)
  shipped --> rto: courier skipped scans (its updates only)
  out_for_delivery --> rto: courier's updates only
  delivery_failed --> delivered: courier's updates only
  out_for_delivery --> lost_or_damaged: courier's updates only
  delivery_failed --> lost_or_damaged: courier's updates only
  rto --> lost_or_damaged: courier's updates only
  delivered --> [*]
  rto_delivered --> [*]
  cancelled --> [*]
```

| Status | Moved by | Shopper sees | Seller sees | Medusa fulfilment |
|---|---|---|---|---|
| `placed` | Checkout | Order placed | New order, accept by [time] | `not_fulfilled` |
| `accepted` | Seller | Seller is packing | To pack | `not_fulfilled` |
| `ready_to_ship` | Seller (pack and ship screen) | Packed | Ready for pickup | `fulfilled` (fulfilment created, `packed_at`) |
| `shipped` | Shipping provider event | Shipped · [courier] [AWB] | In transit | `shipped` (`shipped_at`) |
| `out_for_delivery` | Shipping provider event | Out for delivery | Out for delivery | `shipped` |
| `delivered` | Shipping provider event (or seller proof for self-ship) | Delivered on [date] | Delivered | `delivered` (`delivered_at`) |
| `delivery_failed` | Shipping provider event (NDR) | Delivery attempt failed · [reason] · Reschedule | Delivery failed | `shipped` |
| `rto` | Shipping provider event / attempts used up | Returning to seller | Coming back (RTO) | `shipped` |
| `rto_delivered` | Shipping provider event / seller confirms | Cancelled · refund on the way | Back with you, check the item | `canceled` |
| `lost_or_damaged` | Shipping provider event / ops | We're sorting this out · refund on the way | Lost in transit, claim with courier | `canceled` |
| `cancelled` | Shopper, seller or system | Cancelled · reason | Cancelled · reason | `canceled` |

**Timers** (defaults, per brand):

| Timer | Default | What happens |
|---|---|---|
| Accept window (built, #113) | 2 working hours (10:00 to 18:00 India time on the seller's working days), set per brand (`brand_config.dispatch_rules.accept_hours`), frozen on the order as `order_terms.accept_by` when the checkout is split | The `cancel-unaccepted-orders` job (every 5 minutes) cancels it: full refund, stock released, shopper and seller told, counts against seller health. A late accept works until then. Orders without an `accept_by` are never auto-cancelled |
| Dispatch deadline | From the seller's working days, cut-off time and packing days (#116), frozen on the order when it is placed | Late dispatch is recorded; repeated late dispatch → warning → restricted |
| NDR re-attempts | Set by the shipping provider (usually 2–3) | Then RTO |

---

## 3. Delivery events (from any shipping provider)

Every shipping provider (aggregator, courier or self-ship) is mapped to this one list (ADR-003). Raw provider codes are stored next to the normalised event for support.

| Normalised event | Package status after |
|---|---|
| `pickup_scheduled` | `ready_to_ship` |
| `picked_up` | `shipped` |
| `in_transit` | `shipped` |
| `out_for_delivery` | `out_for_delivery` |
| `delivered` | `delivered` |
| `delivery_attempted` (+ NDR reason) | `delivery_failed` |
| `rto_initiated` | `rto` |
| `rto_in_transit` | `rto` |
| `rto_delivered` | `rto_delivered` |
| `lost` / `damaged` | `lost_or_damaged` |
| `cancelled_by_courier` | stays `ready_to_ship` (seller re-books) |
| `needs_attention` | unchanged; our team looks at it (parcel problems, EC-309) |

Events can arrive late or twice: each is applied once (idempotency on provider + AWB + event + time) and never moves a package backwards.

### 3.1 How it is built (#91, 25 Dec 2026)

- **Stored:** module `package_tracking`: `package_shipment` (one per seller order: provider, courier, AWB, https tracking link, `package_status`, step times, failed attempts and the latest NDR reason) and the append-only `shipment_event` log (normalised event, raw provider code, status before and after, who recorded it, unique idempotency key). Rules in `src/lib/shipping/status.ts`; every move goes through the `record-shipment-event` workflow under the bag's lock (the same lock cancellations take), with a compare-and-set on the status, so two clicks or a cancel at the same moment can't both win.
- **Providers:** `manual` and `self_ship` (`src/lib/shipping/provider.ts`). `manual`: our team enters the courier, AWB and https tracking link on the order page in admin (**Shipping** panel) and moves the steps by hand: Shipped, Out for delivery, Delivered, Delivery failed (reason required), Send back to seller (RTO), Back with the seller, Lost or Damaged. Only the next allowed steps are offered and the server checks them again. `self_ship` (#115): the seller packs, then enters their courier and tracking number, which moves only `ready_to_ship → shipped`, and not while a cancel request is open; our team moves the later steps in the same panel. Aggregators plug in behind the same interface (ADR-003).
- **Packing (#115):** `accepted → ready_to_ship` is the seller's **Mark as packed** (workflow `pack-package`, table `package_packing`); it creates the Medusa fulfilment.
- **Booked couriers (EC-309, 1 Jan 2027):** for a packed `platform` package the seller chooses a courier by price in Seller Centre (`GET /seller/v1/orders/:id/couriers`, then `POST …/courier`); our team can book the cheapest one from the Shipping panel. Couriers on the avoid list aren't offered. The booking provider (Shiprocket first, `src/lib/shipping/shiprocket/`; others plug into `registry.ts`, and the seller's list shows every provider that is set up) books it and asks for the pickup; the `package_shipment` row is written then, still `ready_to_ship`. Its tracking comes to `POST /hooks/v1/delivery-updates/:key`, is checked against a shared token, queued, and applied step by step: repeated and late steps change nothing, and each message's scan history fills in messages we missed. Couriers skip scans, so their updates alone may make the extra moves in §2 (`COURIER_MOVES`); a package with no pickup scan is first marked picked up. A courier cancelled before pickup (by them or us) voids the AWB (`booking_cancelled_at`) and the package can be booked again. While a courier is booked the seller can't change the box. Cancelling the package calls the courier off.
- **Parcel problems (EC-309):** our statuses are our own; a provider's codes are only translated to them. A code that isn't a step but needs a person becomes the event `needs_attention` with our reason (`ATTENTION_REASONS`: pickup failed, on hold, untraceable, recipient issue, return requested, partly delivered). The status stays, the parcel is listed under admin → Cancellations and refunds → **Parcel problems**, and its next delivery event takes it off. A partly delivered parcel never moves by itself, because the refund is a person's decision. A code we don't know is logged and changes nothing. A message about a shopper's return (`is_return`) is ignored until return pickups are built: it must never move the original order.
- **Trying it without an account:** Shiprocket's sandbox only takes requests from its own web page, so development uses our own mock of its API (`npm run mock:shiprocket`, steps in `petals/apps/backend/README.md`). A real account is refused unless `SHIPROCKET_ALLOW_REAL_BOOKINGS=true`. Not built yet: Shiprocket's own label, returns picked up by a courier, answering failed deliveries, and a check for parcels whose last message never came.
- **Team fallback:** the team's Shipped step in admin also covers accepting and packing, for a seller who can't use Seller Centre: a `placed` or `accepted` package can be marked shipped directly (`INTERIM_MOVES`). Sellers never skip a step.
- **Medusa kept in step:** Shipped creates the Medusa fulfilment (unless packed already) and its shipment with the courier label (shipped email, #46); Delivered marks it delivered (delivered email, return window starts). Medusa can't cancel a shipped fulfilment, so for `rto_delivered` and `lost_or_damaged` the Medusa fulfilment stays `shipped` and our `package_status` is the truth (table above says `canceled`; refunds for these come with the RTO and lost-package refund work). Medusa's own admin "mark shipped / delivered" is refused on grouped orders.
- **GST invoice (#90):** issued in the seller's name when they print it for the box (`ready_to_ship`), or at the latest when it moves to `shipped`; cancelling a packed package credits it (architecture §3.4).
- **What shoppers see:** status badge and timeline follow `package_status` once shipped (Out for delivery, Delivery attempt failed · reason in their words, Returning to seller, Returned to seller, We're sorting this out); the team's notes are never shown. Once shipped the shopper can't cancel (§4). A COD parcel refused at the door and sent back counts in the return risk (`refused_cod`, #45).

---

## 4. Cancellation rules by stage

| Package status | Shopper can cancel? | Seller can cancel ("can't fulfil")? | Refund | Seller impact |
|---|---|---|---|---|
| `placed` | Yes, instantly | Yes, with reason | Full | Counts towards cancellation rate |
| `accepted` | Yes, instantly | Yes, with reason | Full | Counts towards cancellation rate |
| `ready_to_ship` | Request only; approved if not yet picked up | Only for stock problems | Full | Counts towards cancellation rate (§4.1) |
| `shipped` and later | No: refuse delivery or return after delivery | No | Via RTO or return | — |

- Who pays on a cancelled or RTO package: see §4.1.
- COD packages refused at the door go to RTO and raise the shopper's COD risk score (#89).

**Built (#113):** the seller accepts (`POST /seller/v1/orders/:id/accept`, one `package_acceptance` row) or says they can't fulfil a `placed` or `accepted` order (`POST /seller/v1/orders/:id/decline`: out of stock, damaged, can't ship in time, listing mistake, something else with a note for our team). Packed orders are cancelled through seller support for now. Every cancellation, whoever asks (`requested_by`: `shopper`, `admin`, `seller`, `system`), runs the same `cancel-package` workflow under the bag's lock, so an order is never both accepted and cancelled, or refunded twice.

**Built (#44):** `POST /store/v1/orders/:id/packages/:packageId/cancel` (owner only; reasons: changed my mind, ordered by mistake, found it cheaper elsewhere, delivery date too late, wrong size or colour, something else with a note). `placed` and `accepted` cancel at once; a packed package that hasn't shipped records a **cancel request** (`package_cancellation.status = requested`) the team approves or refuses with a note in admin (order page → Package panel, or **Cancellations and refunds**); shipped and later is refused. The team can also cancel a placed or packed package (`POST /admin/v1/packages/:id/cancel`; reasons: seller can't fulfil, shopper asked us, suspected fraud, something else). The `cancel-package` workflow runs under the bag's lock (the one the order split takes, ADR-007): it records the cancellation and its refund first, cancels an unshipped fulfilment, releases the stock holds, cancels the package's own uncaptured COD payment and the Medusa order (`order.canceled`, so the email goes), then asks for the refund. Online payments get the package's whole payment allocation back, less anything already refunded for it, through Medusa's payment module on the checkout order's payment (idempotency key = the `package_refund` id, also Razorpay's refund `receipt`; before sending, the provider looks for a refund with that receipt, so a timed-out attempt is never sent twice). COD packages have nothing to refund. A refund failure never undoes the cancellation: the refund is marked `failed`, retried every 15 minutes up to 5 times (`retry-package-refunds`), then a person retries it in admin; the shopper sees "Refund on the way". If the payment carries a refund no package refund accounts for, package refunds on that order stop until the team checks it. Medusa's own **Cancel order** and **Refund** on grouped orders are refused (they would refund the whole checkout or a seller's share out of turn). The order group's status (§1) is worked out on each read from its packages. A cancelled package's fulfilment isn't re-created if a later step fails (it shows as placed again).

### 4.1 Who pays when a package doesn't complete (decided 12 Dec 2026, changed 27 Dec 2026, #267)

Every row is a setting: admin → **Money rules** (`money_rule_version`, versioned with a start date). An order keeps the rules in force when it was placed (`order_terms.money_rules`), and `settleCase` (`src/lib/who-pays.ts`) works out every row from them. All values are placeholders until we have met sellers and a CA.

| Case | Our fees | Courier to the shopper | Courier back | Payment charge | Decided by |
|---|---|---|---|---|---|
| Shopper cancels before dispatch | Given back | – | – | – | 12 Dec |
| Seller cancels or can't fulfil | Given back; counts against the cancellation rate; optional charge (₹0) | – | – | – | 12 Dec |
| Return: changed their mind | Given back; optional processing fee (₹0) | Shopper | Shopper | Shopper | Irshad, 27 Dec |
| Paid online, refused at the door | Given back | Shopper | Shopper | Shopper | Irshad, 27 Dec |
| Paid online, wrong address or nobody there | Given back | Shopper | Us | Us | Claude's suggestion |
| Return: size or fit | Given back; optional processing fee (₹0) | Shopper | Seller | Us | 12 Dec; that size isn't "a change of mind" is Claude's reading |
| Return: damaged, wrong, not as expected | Kept | Seller | Seller | Us | No charge to the shopper: Irshad, 27 Dec. Who pays instead: 12 Dec |
| Cash on delivery, refused or not reached | Given back | Us and the seller, half each | Us and the seller, half each | – | Irshad, 27 Dec. A refusal is also charged on the shopper's next order, when that is switched on (below) |
| Courier failed, lost or damaged it | Given back | Us, claimed from the courier | Us | Us | 12 Dec; full refund with delivery: Irshad, 27 Dec |

- **The shopper's part comes off the refund.** The courier to the shopper is the delivery charge they already paid, so "Shopper" there means it isn't refunded. The delivery charge is refunded only when the whole package comes back together. A refund never goes below ₹0; what it can't cover is ours.
- **Example** (₹1,000 item, ₹75 delivery, paid online, changed their mind): ₹1,000 − ₹80 courier back − ₹25.37 payment charge (2.36% of ₹1,075) = **₹894.63**.
- **Costs** are settings too: ₹80 for the courier back and 2.36% for the payment charge, until real bills are known.
- **Mixed reasons in one return:** the reason kindest to the shopper counts for the whole parcel (Claude's suggestion).
- **Shoppers are told first:** the payment step, the return policy page and the return form show what comes off; the order shows the sum afterwards.
- **Orders placed before these rules** were sold with nothing taken off, so nothing is.
- **Refused cash on delivery, charged on the next order (#271, Irshad 27 Dec; off until a lawyer has checked it).** When a package comes back because the shopper refused it, its courier cost (the delivery charge without the cash on delivery fee, plus the courier back) is recorded once per package in `refusal_charge`:

  | From | To | When |
  |---|---|---|
  | – | `not_charged` | Refused; the setting was off when the order was placed. Only a record; never charged later |
  | – | `owed` | Refused; the setting was on when the order was placed |
  | `owed` | `paid` | The shopper's next order is placed with the charge on it. The seller gets back the half they bore, on their ledger; we keep ours |
  | `owed` | `waived` | Our team waives it with a reason, or the shopper deletes their account |
  | `paid` | `owed` | Only when placing that order is undone |

  When a bag filled while signed out joins an account that owes one, a payment already started on it is ended, so the shopper sees the new total and pays again. An order placed without signing in can't be matched to a refusal.
  Claude's suggestions, not confirmed by Irshad: only a refusal counts, not "nobody home"; the next order is paid online, as another cash on delivery order could be refused too; cash on delivery comes back once the charge is paid or waived; the charge stays paid if that next order is cancelled or returned; switching the setting off stops collecting what is owed. Shoppers read it on the payment step before a cash on delivery order and in the return policy, and see it as its own line, with the order it is for, before they pay.
- **For a CA or lawyer to confirm:** charging a refused parcel on the next order (consent under the dark patterns guidelines 2023, GST on the amount); rule 4(8) of the E-Commerce Rules 2020 limits cancellation charges, which may cover the charge for refusing a paid parcel.

---

## 5. Payment (one per checkout, split across seller orders)

The shopper pays once for the whole order group. The captured amount is **allocated** to each seller order (its items, delivery charge and taxes), recorded per seller order so refunds, payouts and invoices stay per seller. A refund on one seller order refunds only that seller order's share, through the same provider payment.

| Status | Meaning | Medusa payment collection | Each seller order `payment_status` |
|---|---|---|---|
| `pending` | Payment started with the provider | `awaiting` | `awaiting` |
| `authorised` | Provider confirmed the payment, not yet captured | `authorized` | `authorized` |
| `captured` | Money taken; order is placed | `completed` | `captured` |
| `failed` | Declined, timed out or cancelled by the shopper | `failed` / `canceled` | `not_paid` |
| `partially_refunded` | Some packages cancelled or returned | `completed` | `partially_refunded` |
| `refunded` | Everything refunded | `completed` | `refunded` |

- **Online payments** are captured at checkout (no separate capture step), unless a provider requires delayed capture.
- **Cash on delivery** is its own payment provider (`pp_cod_cod`, #89): `cod_pending` (order placed, nothing paid; Medusa payment `authorized`, never captured at checkout) → `cod_collected` (courier collected on delivery) → `cod_remitted` (shipping provider paid us). A COD package that goes to RTO ends `cod_cancelled`. COD is offered only when every rule passes (brand switch; shopper not blocked; every item allowed by product, category and seller; no other unfinished COD order, `cod_rules.max_open_orders`; total with fee within the limit; delivery chosen), and is checked again when the order is placed. One bag per shopper is placed at a time (a second one sent meanwhile gets 409), so two together can't pass the limit. The COD fee (₹49 to start) is charged inside the delivery price and shared across the seller orders like delivery; each seller order's share is kept in its order terms (`cod_fee`).
- Payment events come from the provider's webhook, signature-checked and idempotent (CLAUDE.md). The order is placed only on a confirmed capture or a confirmed COD order, never on the browser redirect alone.
- Stock is reserved only when the order is placed, after the payment is confirmed (#42), so a failed or abandoned payment never holds stock and there is nothing to release. A failed attempt leaves the payment `pending`: the shopper can pay again on the same provider order.
- **Paid but not placed:** a **payment check** every 5 minutes (job `reconcile-razorpay-payments`) looks at bags paid through the provider that have no order and have been quiet for 15 minutes. If the provider confirms full payment it places the order (shopper closed the window and the webhook was lost); if the order can't be placed (an item sold out meanwhile), Medusa's cart-completion compensation refunds the payment in full. If that refund fails, the next runs try again until it goes through. A bag whose earlier payment was already refunded never becomes an order: the shopper pays again. Bags still being paid for are never touched. Which bags were paid is read from one list of the provider's recent payments (the last 2 hours; 3 days once an hour, 10 days once a day), so abandoned bags cost no requests (EC-298).
- **Paid, but the payment is on no bag (#208):** if the bag changes after the shopper paid (a second tab, a dropped connection), checkout makes a new provider order for the new total and the paid one is left on no bag. Every 15 minutes a second check (job `refund-payments-without-order`) asks the provider for its captured payments (the last 6 hours; 3 days once an hour, and 10 days once a day, because a refund can fail days after it was accepted) that are at least 30 minutes old, and refunds in full, once, each one made by our checkout that is on no order and isn't an open bag's current payment (those belong to the 5-minute check). Payments our checkout didn't make (e.g. payment links) are left alone. Each refund is recorded before it is asked for (`orphan_payment_refund`, one row per provider payment, so it is never refunded twice), logged, and listed in admin under **Payment refunds**; a failed refund is retried up to 5 times, then needs a person.
- **One order per seller (#209, ADR-004, ADR-007):** right after Medusa places the order from the bag (`order.placed`), it is grouped: one seller → that order is the seller order; several → one order per seller, each with its own lines, delivery share, taxes and stock holds, and the placed order is archived as the checkout record holding the payment. The group has the shopper's number and the payment allocation per seller order. A split that fails is undone and retried every 10 minutes (`split-ungrouped-orders`); the paid order is never refunded for it. At the same moment each seller order gets its **order terms** (#202): fee rule and rates, delivery zone, weight slab and charge, return window, COD, and the policy and seller agreement versions in force; refunds, returns, claims and payouts read these, never today's settings.
- **One order per payment (#42):** placing the order is idempotent per bag (lock on the cart plus a check for an existing order), so pressing Place order twice, retries after a slow confirmation and repeated webhooks all end in the same single order.

---

## 6. Return (per package, shopper-initiated)

```mermaid
stateDiagram-v2
  [*] --> requested: within the return window
  requested --> approved: seller approves (or auto-approve rule)
  requested --> rejected: seller rejects with reason
  requested --> team_review: medium or high risk / no answer in 24 hours
  rejected --> team_review: at once after a seller rejection / shopper appeals once
  team_review --> approved
  team_review --> closed: rejection upheld
  approved --> pickup_scheduled
  pickup_scheduled --> picked_up
  pickup_scheduled --> cancelled: shopper cancels / pickup failed twice
  picked_up --> received: seller receives
  received --> accepted: inspection passes
  received --> claim_raised: item came back wrong
  accepted --> refunded
  claim_raised --> refunded: shopper refunded; claim settled separately (§8)
  refunded --> [*]
  closed --> [*]
  cancelled --> [*]
```

| Status | Moved by | Shopper sees | Medusa return |
|---|---|---|---|
| `requested` | Shopper | Return requested | `requested` |
| `approved` | Seller / rule / team | Return approved · pickup on [date] | `requested` |
| `rejected` | Seller | Return not accepted · reason · Ask us to review | `canceled` (after review) |
| `team_review` | System | We're reviewing your return | `requested` |
| `pickup_scheduled` / `picked_up` | Shipping provider events | Pickup scheduled / Picked up | `requested` |
| `received` | Seller / shipping event | Received by the seller | `received` (or `partially_received`) |
| `accepted` | Seller (inspection) | Refund on the way | `received` |
| `claim_raised` | Seller | Refund on the way (the claim is between us and the seller) | `received` |
| `refunded` | Refund completes | Refunded on [date] | `received` + refund recorded |
| `cancelled` / `closed` | Shopper / system / team | Return cancelled / closed | `canceled` |

- **Window:** from `delivered_at`, `return_window_days` in the brand config (Selected by Mike: 3 days). Each product shows "Returnable within N days" or "Not returnable" (PRD §5).
- **Checks:** fabrics and bags need the Selected by Mike tag code; skin and hair care are matched on batch number (PRD §5).
- **Exchange** is a return plus a new package for the replacement size, when the seller has stock; otherwise a refund.
- **Built (#183, #45):** a shopper returns one or more items of a delivered package from the order detail (**Return**, with "Return until [date]"): a reason per item (too small, too big, doesn't fit, uncomfortable to wear, arrived damaged or defective, looks different from the photos, finish or quality not as expected, wrong item sent, changed my mind), at least 2 photos for damaged, different from the photos, not as expected and wrong item (up to 3; re-encoded, private), the pickup address (delivery address or a saved one) and, for cash on delivery orders, a UPI ID (encrypted, shown as its last 4). Not returnable: products curated as not returnable, and skin and hair care once delivered (damage is reported within 48 hours through Report a problem). Each return creates Medusa's return for the seller order (`requested`; email "return requested"). **Low-risk returns are approved at once**, unless an item is reported damaged, wrong, not as expected or different from the photos: those go to the seller first (below); a medium or high **return-abuse risk** (account age, returns in the last 90 days, return rate, refused COD parcels; thresholds in `RISK_RULES`, `src/lib/order-care/risk.ts`) needs photos on every item and goes to `team_review`; high risk also turns cash on delivery off. Until courier events move them, **our team** moves the steps after approval in admin (**Returns**): pickup scheduled → picked up → received (Medusa receives the items, back in stock at the seller's location; email "return received") → accepted or claim raised (with a reason), which refunds the returned items' value (what the shopper paid for those units), less what §4.1 makes the shopper pay for that reason: online through the checkout payment (idempotent, capped by the package's share, §7), COD as `pending_payout` that ops pays to the UPI ID and marks paid; the return then shows `refunded`. Team review → approved or rejected (with a reason the shopper sees); rejected → closed. The shopper can cancel a return until pickup (Medusa's return is cancelled too). One open return per package; a package whose return was refunded can't be returned again (v1).
- **Built (#127), seller review:** the seller has **24 hours** to answer a `requested` return in Seller Centre (**Returns**; email with a link). Approve → `approved`. Reject needs a reason: the return is recorded as `rejected` by the seller and moves straight on to `team_review`; the shopper sees the seller's reason and that our team is taking a second look, and Medusa's return stays open until our team decides. No answer in time: the `escalate-unanswered-returns` job (every 5 minutes) moves it to `team_review`. Our team can answer a `requested` return for the seller. The seller sees the reason, note, photos, how long the shopper has been a customer, their order and return counts and the risk level; never their name, address, UPI ID or the risk reasons.
- **Appeal (#127):** when **our team** has rejected a return, the shopper can **Ask us to review** once, within 7 days, with a note (→ `team_review`). Our team then approves it (Medusa gets a new return, as the rejection cancelled the first) or closes it with a reason the shopper sees; that is final. Refused when another return is open for the package or the items have been returned since.
- **Not built yet:** offering an exchange instead of a refund; the money rules (fees, delivery, invoice, price difference) aren't decided.
- **Seller inspects within 48 hours** of the return arriving, then accepts it or opens a claim; after that it counts as accepted. Return shipping: §4.1.

---

## 7. Refund

| Status | Meaning |
|---|---|
| `pending` | Triggered by a cancellation, RTO, lost package or accepted return |
| `processing` | Sent to the payment provider. Once it has accepted the refund (`provider_refund_id` set) it is on the way, which can take days |
| `refunded` | The provider says the refund is processed: accepted alone is never shown as refunded |
| `failed` | Provider rejected it, or accepted it and failed it later; retried up to 5 times, then ops retries or pays out manually |

Allowed moves: `pending` → `processing` → `refunded` or `failed`; `failed` → `processing` (retry); `refunded` → `failed` only when the provider itself says that refund failed.

- **On the way until paid (EC-297):** the provider's signed messages `refund.processed` and `refund.failed` (subscriber `payment-refund-webhook`) name the refund, and the provider is then asked how it stands, so a forged, repeated or late message changes nothing. In case a message is lost, `retry-package-refunds` asks about refunds still on the way: every hour on the first day, then every 6 hours, at most 20 a run. A return is completed only when its refund is paid.
- **A refund that fails after it was accepted** goes back to `failed` and shows in admin. Medusa's refund record and the order's refund transaction are taken off, so the money counts as unrefunded again, and the retry uses a new key (`rounds`), because a provider never takes the same one twice. Refunds of payments without an order (§5) follow the same rules, where `pending` with a `provider_refund_id` means on the way.

- **Paid packages that never arrive (#268):** when a package is lost, damaged on the way or back with the seller, one refund is made (`package_refund` kind `undelivered`, one per shipment). The last failed attempt picks the rule in §4.1: refused at the door → the shopper pays the courier and the payment charge; not home, unreachable, wrong address or rescheduled → the delivery charge is kept; anything else, lost or damaged → everything they paid, delivery included. Cash on delivery: nothing was paid, nothing is refunded. The shopper sees the refund and its sum on the order. `retry-package-refunds` also picks up a refund that was missed.
- **Online payments** are refunded to the original method. **COD** refunds need the shopper's UPI ID or bank account, collected on the return screen and checked before paying.
- Each refund is linked to its package, return and payment, uses an idempotency key, and is written to the audit log.
- Target times shown to shoppers (e.g. "5–7 working days") come from the payment provider ⚑ confirm per provider.

---

## 8. Seller claim (return came back wrong)

| Status | Meaning |
|---|---|
| `filed` | Seller files within the deadline with evidence |
| `under_review` | Our team checks the evidence, tag code or batch number |
| `approved` | Seller is reimbursed (tolerance rule below); we recover from the shopper or courier where possible |
| `rejected` | Seller bears the loss |
| `withdrawn` | Seller withdraws |

Rules (decided 12 Dec 2026, all editable in admin):

- **Inspect** within 48 hours of the return arriving; **file** a claim within **7 days** of arrival.
- **Evidence:** photo of the sealed package with the label on, photos of the contents, an unboxing video for high-value items (threshold is a setting), and a reason from a fixed list.
- **Automatic checks:** SBM tag code must match (missing or wrong code = swap); batch number must match for skin and hair care; courier weight records compared.
- **Decision** within **5 working days**. Valid claims are reimbursed under the **8% tolerance rule** (agreed earlier; exact formula recorded with the D3 fee model). Repeat abusers are flagged through the return-abuse score.
- **One appeal** per claim, then it is closed.

---

## 9. Inventory buckets

Medusa keeps three numbers per item and stock location; available stock is worked out.

| Bucket | Meaning | Where it lives |
|---|---|---|
| **On hand** | Physically with the seller and sellable | Medusa `stocked_quantity` |
| **Reserved** | Held for orders placed but not yet shipped. Reserved **at checkout, never on add-to-bag** (CLAUDE.md) | Medusa `reserved_quantity` |
| **Available** | On hand − reserved. What the storefront sells | Worked out by Medusa |
| **Incoming** | Restock on its way to the seller | Medusa `incoming_quantity` |
| **In return transit** | Returned items on their way back | Return lines (`picked_up`), not added to on hand |
| **Quarantine** | Came back damaged, used or wrong; not sellable until the seller decides | A "Returns hold" stock location per seller |
| **Off sale (batch)** | Skin and hair care batches under 6 months' shelf life, expired or recalled | `batch.status` (`off_sale`, `expired`, `recalled`); not counted in on hand |

Moves:

| Event | Effect |
|---|---|
| Payment captured / COD confirmed | + reserved |
| Payment failed or timed out, package cancelled before shipping | − reserved |
| Package shipped | − reserved, − on hand |
| RTO delivered, item fine | + on hand (seller confirms) |
| Return received, inspection passes | + on hand (seller confirms) |
| Return received, item not sellable | + quarantine |
| Batch near expiry (daily job) | batch off sale, − on hand |
| Seller edits stock | on hand set; can't go below reserved |

Variant stock for skin and hair care is the sum of `live` batches; allocation is first-expiry-first-out (backend-schema §4.3).

---

## 9.1 Seller payout (#121)

An order **settles** once: delivered and kept, 7 days after delivery (admin → Money rules) and never before its return window has closed, with no return open; cancelled, lost or back with the seller, straight away. Its amounts then go on the seller's ledger. If a return is decided differently later (an appeal), only the difference is added.

Every night at 2:30 AM India time each seller who is owed money gets one payout with everything on their ledger. Not while a new bank account is being checked, without a bank account, or while suspended: the money stays on the ledger. A negative balance waits for later sales.

| From | To | Who | Note |
|---|---|---|---|
| – | `scheduled` | System | One per seller and day |
| `scheduled` | `processing` | Admin, or a payout provider | Refused while the seller is on hold or has a new bank account |
| `scheduled`, `processing` | `paid` | Admin | Needs the bank's reference. Final |
| `scheduled`, `processing` | `failed` | Admin, or a payout provider | Needs a reason. Still owed; never paid by another run |
| `failed` | `scheduled` | Admin | To the bank account in force now |

**Records only.** The one provider is `manual`: our team pays by bank transfer and marks it paid. No code moves money. Income-tax TDS (EC-246) isn't taken off, and TCS is taken on goods and delivery (EC-247); both wait for the CA.

---

## 10. Other statuses (defined elsewhere)

| Thing | Statuses | Where |
|---|---|---|
| Seller | draft, submitted, in_review, needs_changes, approved, restricted, paused, suspended, closed (§13) | backend-schema §3.3 (built) |
| Seller user | invited, active, disabled | backend-schema §3.3 (built) |
| Listing (product approval) | draft, pending, live, sent_back, inactive | backend-schema §4.1 |
| Support ticket | new, acknowledged, waiting, resolved, escalated (built, §12) | backend-schema §5.3 |
| Shopper message (#92) | sending → sent, failed or skipped; a failed (or stuck "sending", after 10 minutes) message is retried when the same event comes again, a sent one never is | backend-schema §5.1 |
| Payout | scheduled, processing, paid, failed | §9.1 |

---

## 11. Open points

| ⚑ | Question | Decided in |
|---|---|---|
| 1 | ~~Who pays on cancelled, RTO and returned packages~~ | **Decided 12 Dec 2026: §4.1** (fee amounts still from D3, shipping amounts from D4) |
| 2 | ~~Return deadlines, evidence, who decides~~ | **Decided 12 Dec 2026: §6, §8** |
| 3 | ~~Claim deadlines and compensation~~ | **Decided 12 Dec 2026: §8** (8% tolerance formula written down with D3) |
| 4 | ~~Package = separate Medusa order or a fulfilment~~ | **Decided 12 Dec 2026: one Medusa order per seller in an order group (ADR-004)** |
| 5 | Refund timing shown per payment provider | Payment provider setup (Sprint 4) |

## 9. Seller application (board #102)

| From | To | Who | Rule |
|---|---|---|---|
| `draft` | `submitted` | Seller (agreement step, #103) | Steps 1–4 done |
| `submitted` | `in_review` | Admin | First check recorded |
| `submitted`, `in_review` | `approved` | Admin | Every requirement verified: identity call, owner email, GSTIN, PAN, active bank account, each required document |
| `submitted`, `in_review` | `needs_changes` | Admin | Note for the seller required; rejected items show their own notes |
| `submitted`, `in_review` | `closed` | Admin | Reject (EC-260): reason required and emailed to the seller; Seller Centre is closed to them. No way back in admin |
| `needs_changes` | `submitted` | Seller (#103) | After fixing; changed details need a new check |

Every check and decision is an append-only `seller_check` row (who, when, notes). Later moves (`restricted`, `paused`, `suspended`) are in §14.

## 10. Product listing (board #104)

| From | To | Who | Rule |
|---|---|---|---|
| `draft`, `sent_back`, `inactive` | `pending` | Seller (approved account) | "Send for review" |
| `pending` | `live` | Admin (Mike) | Approve; prices recorded |
| `pending`, `live` | `sent_back` | Admin | Reason required, shown to the seller |
| `pending`, `live` | `inactive` | Seller or admin | Off sale |
| `live` | `pending` | System | A price moved more than 30% from the approved price |
| `live` | `pending` | Seller | Changed the name, subtitle, description or category (move `edited`, #28) |

Only `live` products are published (visible in the Store API). Every move is a `listing_review` row (who, when, why).

## 12. Support ticket (board #47, #185, #186)

One model for grievances and reported problems (`support_ticket`, backend-schema §5.3). Due dates are fixed when the ticket is filed: **acknowledge by** filed + 48 hours, **resolve by** filed + one calendar month (Consumer Protection (E-Commerce) Rules 2020). The moves below are an allowlist in `src/lib/support.ts` (`canMove`); anything else is refused.

| From | To | Who | Rule |
|---|---|---|---|
| `new` | `acknowledged` | System | Grievance: the acknowledgement email to the address given was sent (`ack_sent_at`) |
| `new` | `acknowledged` | Admin | By hand (e.g. the email failed, or a reported problem was picked up) |
| `new`, `acknowledged` | `waiting` | Admin | Our team replied (#186); acknowledges it too if it wasn't |
| `waiting` | `acknowledged` | Shopper | The shopper replied |
| `new`, `acknowledged`, `waiting` | `resolved` | Admin | Resolution note for the shopper required (`resolved_by` team) |
| `new`, `acknowledged`, `waiting` | `resolved` | Shopper | "Mark as solved" (`resolved_by` shopper) |
| `resolved` | `acknowledged` | Shopper | "No, reopen", within `SUPPORT_RULES.reopen_days` (7) of `resolved_at`; counts `reopened_count` |
| `new`, `acknowledged`, `waiting` | `escalated` | Shopper | Problems only: opens a linked grievance (`escalated_to_id` / `escalated_from_id`) with its own 48-hour and one-month dates and the acknowledgement email |

Replies are refused on `resolved` (reopen first) and `escalated` tickets (the grievance carries on). A resolved ticket's resolution note can't change. A shopper reply on a `new` or `acknowledged` ticket leaves the status as it is. Admin sees open tickets (`new`, `acknowledged`, `waiting`) past either due date as overdue.

## 13. Seller settings change (board #131)

A trading seller's bank account, business details and closing the account go through our team (`seller_change`, one waiting request per kind). Until approval the current details stay in force.

| From | To | Who | Rule |
|---|---|---|---|
| – | `pending` | Seller (owner) | Bank and close need the password again. Bank: payouts on hold for 24 hours and until decided. Close: refused while an order isn't delivered, a return window is running, or a return, claim or refund is open; products come off sale at once |
| `pending` | `approved` | Admin | The new details apply and a `seller_check` row records the check. Close: blockers are checked again, our team confirms payouts are settled, the seller becomes `closed` |
| `pending` | `rejected` | Admin | Reason required, shown to the seller |
| `pending` | `cancelled` | Seller (owner) | A bank change's 24-hour hold still runs out |

`closed` ends access to Seller Centre. Orders, invoices, bank and tax records stay. The owner is emailed about every request, decision, password change and pickup address change, whatever channels they chose.

## 14. Seller account health (board #129)

A step on a seller's account is a `seller_action` row; at most one is in force. `seller.status` follows it. The daily check (`check-seller-health`, 5:30 am India time) counts five numbers from orders and returns, compares them with the targets in force (admin → Seller health → Targets) and moves at most one step a day.

| Step | Seller status | What changes |
|---|---|---|
| `warning` | `approved` | Nothing yet; the seller is told which number slipped |
| `restricted` | `restricted` | No new products, imports or submissions |
| `paused` | `paused` | Also no new orders: products can't be bought, bags with them can't be paid for |
| `suspended` | `suspended` | By our team only. As paused, and Seller Centre is closed |

| From | To | Who | Rule |
|---|---|---|---|
| none | `warning` | Daily check | A number is outside its target with at least `min_orders` (10) counted |
| `warning` | `restricted` | Daily check | Still outside after `restrict_after_days` (7), no better than when the step began, and no appeal waiting |
| `restricted` | `paused` | Daily check | Still outside after `pause_after_days` (14), no better than when the step began, and no appeal waiting |
| `warning` or `restricted`, set by the daily check | lifted | Daily check | The numbers that caused it are back inside their targets, over at least `min_orders`; causes not settled carry over to the next step. A seller with too few orders to show it can appeal. A pause ends only when our team lifts it |
| any | any other, or lifted | Admin | Reason required, shown to the seller. The daily check leaves a step set by hand alone |

Appeal: the owner can appeal each step once while it is in force (`open`). Our team accepts (the step ends) or rejects (it stays), with a note the seller sees. After our team lifts a step, the daily check starts nothing new for 30 days, because the old orders are still in the numbers. Orders already placed must still be shipped; a suspended seller has no Seller Centre, so our team handles those. The owner is emailed about every move.
