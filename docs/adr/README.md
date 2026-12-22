# Architecture decision records

One file per decision that is hard to reverse. Copy `template.md`, give it the next number, and open it in the same PR as the change it explains.

| # | Decision | Status |
|---|---|---|
| [001](0001-medusa-platform.md) | Medusa 2.x + Next.js as the commerce engine | Accepted |
| [002](0002-multi-brand-via-sales-channels.md) | Multi-brand through Medusa sales channels on one backend | Accepted |
| [003](0003-provider-neutral-integrations.md) | Provider-neutral integrations, several providers at once | Accepted |
| [004](0004-one-order-per-seller.md) | One Medusa order per seller, grouped under one checkout | Accepted |
| [005](0005-encrypt-seller-kyc-and-bank-data.md) | App-level encryption for seller KYC and bank data | Accepted |
| [006](0006-delivery-zones-and-trusted-pricing.md) | Delivery zones from PIN codes, priced on the server | Accepted |
| [007](0007-split-orders-after-cart-completion.md) | Split seller orders right after cart completion | Proposed |

Statuses: Proposed, Accepted, Superseded by ADR-NNN, Rejected. Never edit an accepted ADR's decision; write a new one that supersedes it.
