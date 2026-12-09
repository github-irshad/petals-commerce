# ADR-002: Multi-brand through Medusa sales channels on one backend

- **Status:** Accepted
- **Date:** 2026-11 (recorded 2026-12-09)
- **Board task:** #23

## Context

Selected by Mike is the first brand. Phase 4 adds a second brand on the same engine. Each brand needs its own storefront, domain, look, catalogue selection, return window, shipping rules and message templates, while sellers, orders, admin and reporting stay in one place.

## Options

1. **One deployment and database per brand:** strong isolation. Every brand repeats infrastructure, upgrades, admin and seller accounts; cross-brand reporting needs a data pipeline.
2. **Multi-tenant fork per brand:** shared code but diverging copies over time.
3. **One backend, one database, a Medusa sales channel per brand:** each storefront uses its brand's publishable API key, which scopes products, carts and orders to that sales channel. Brand-specific settings live in a `brand-config` record linked to the channel, and each storefront loads its own theme.

## Decision

Use **one Medusa backend with one sales channel per brand**. A brand is: sales channel + publishable API key + `brand-config` record + storefront theme and domain. Code reads brand behaviour from the request's sales channel and `brand-config`, never from hard-coded brand checks.

## Consequences

- Adding a brand is configuration plus a theme, not a new deployment.
- Sellers and admins work in one place across brands.
- Every store route must respect the publishable key's sales channel, and tests must cover it.
- One outage affects every brand, and one brand's load affects the others. A brand that outgrows the shared setup can move to its own server running the same code.
- Brand settings that grow beyond simple fields may need their own module; review this when the second brand starts.
