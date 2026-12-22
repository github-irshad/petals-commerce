# ADR-007: Split seller orders right after cart completion

- **Status:** Proposed
- **Date:** 2026-12-22
- **Board task:** #209 (implements ADR-004)

## Context

ADR-004 decided one Medusa order per seller, grouped under one checkout. Medusa's `completeCartWorkflow` always makes **one** order from a cart, and three places call it: the storefront's Place order, Medusa's own payment webhook flow (`processPaymentWorkflow`, used by Razorpay) and our payment check job (#42). Fulfilment ships items against stock reservations tied to the order's line item ids. The one payment stays on one payment collection.

## Options

1. **Our own completion workflow** that creates one order per seller directly. Every caller would have to use it, including the webhook flow, which is Medusa's: we would copy about 300 lines of Medusa's completion logic and keep it in step with every Medusa upgrade.
2. **Medusa's marketplace recipe:** complete the cart into a parent order, then create a child order per seller with `createOrderWorkflow`. That workflow re-prices items and checks stock again after the parent already reserved it, so a child order fails when stock is exactly enough, and fulfilment of child items finds no reservation.
3. **Split inside completion, through Medusa's `orderCreated` hook.** Not possible: in Medusa 2.22 the hook is declared but not exposed (only `validate` can be consumed).
4. **Split right after completion, on Medusa's `order.placed` event.** Completion stays Medusa's, so every caller ends the same way. The event is only released once completion has committed. Our own workflow does the split with its own compensation; a safety-net job groups any placed order the event missed.

## Decision

Option 4. A subscriber on `order.placed` runs the `place-order-group` workflow (locked per bag, once per bag); the job `split-ungrouped-orders` (every 10 minutes) retries anything left ungrouped:

- Every placed bag gets an **order group** (`order_group`: sequential shopper number, customer, cart, checkout order, total) and a **payment allocation** per seller order (amounts add up to the group total).
- **One seller in the bag** (the common case at launch): the completed order *is* the seller order. It is linked to its seller and its group; nothing else is created.
- **Several sellers:** a seller order is created per seller with the order module directly, copying each line exactly as the cart priced and taxed it (no re-pricing, no second stock check). Delivery is split by each seller package's charge, taxed from that seller's state (#196). The stock reservations move to the seller orders' lines, so each seller fulfils its own order. The completed order stays as the **checkout record**: it keeps the payment collection, is marked `metadata.sbm_checkout = true` and archived, and is never fulfilled.

## Consequences

- Payment webhooks, the payment check job and Place order all produce the same split, on top of Medusa's own idempotency (one order per cart).
- The split happens a moment after the order is placed, not in the same transaction. If it fails it is undone (stock holds back on the placed order) and retried by the job; the paid order is never refunded because of it. Until it runs, the placed order is one order with every item, so seller views must only show grouped orders.
- Each seller order uses Medusa's own statuses, fulfilments and returns. The payment collection stays on the checkout record, so seller orders have none of their own: refunds go through the one payment on the checkout record, capped by the seller order's allocation (built with refunds, Sprint 5). Returns must be allowed on seller orders only, never on the checkout record.
- The split is locked per bag, but order cancellation (built with Sprint 5) doesn't take that lock yet. The checkout record is archived only if still pending, and undo never restores a status it didn't write or stock holds for a cancelled order. When cancellation is built it must take the same bag lock (and cancel the seller orders with their checkout).
- If the seller orders' totals don't add up to the payment (within ₹1 of rounding), the split stops and is undone rather than putting the gap on one seller.
- For multi-seller bags the admin order list also shows the archived checkout record; admin and seller views filter it out by `metadata.sbm_checkout`. Shopper order views list order groups, not raw orders.
- If Medusa changes the `order.placed` event or how reservations reference line items, the split must be re-tested on upgrade (integration tests cover both).
