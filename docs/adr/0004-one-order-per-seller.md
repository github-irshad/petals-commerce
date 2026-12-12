# ADR-004: One Medusa order per seller, grouped under one checkout

- **Status:** Accepted
- **Date:** 2026-12-12
- **Decided by:** Irshad (owner)
- **Board task:** #88 (per-seller packages), lifecycles doc #188

## Context

A shopper can buy from several sellers in one checkout and pay once. Each seller packs, ships, cancels and handles returns on their own, and is paid out separately. Example: ₹2,000 saree from Seller A and ₹500 serum from Seller B, paid as ₹2,500; the saree is delivered, the serum is cancelled and ₹500 is refunded.

## Options

1. **One Medusa order with all items, one fulfilment per seller.** Checkout stays standard. But the order has one status (it can't be both delivered and cancelled), so per-seller status, refunds against one seller and payout splits all need our own logic on top.
2. **One Medusa order per seller, linked to one checkout (order group).** Each seller order uses Medusa's built-in statuses, refunds, returns and fulfilments, and belongs to exactly one seller. We build the checkout step that splits the cart, the one shopper-facing order view, and the split of one payment across the seller orders.

## Decision

Option 2. Each seller's part of a checkout is its own Medusa order, linked to an `order_group` that holds the shopper-facing order number, the single payment and how that payment is allocated to each seller order. Chosen because each seller order can be followed and debugged on its own.

## Consequences

- Order, refund, return and payout logic per seller uses Medusa's standard features.
- We build: cart split by seller at checkout (inside the order-placement workflow, with compensation), the order group and its sequential number, payment allocation per seller order, partial refunds on the one provider payment, and a combined order view for shoppers.
- Shopper-facing numbers: group `SBM-1001`, seller orders `SBM-1001-A`, `SBM-1001-B`.
- Every query on these orders still checks ownership (customer for the group, seller for each order).
