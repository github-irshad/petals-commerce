# ADR-001: Medusa 2.x + Next.js as the commerce engine

- **Status:** Accepted
- **Date:** 2026-11 (recorded 2026-12-09)
- **Board task:** #23

## Context

Selected by Mike is a curated, multi-seller fashion and beauty marketplace for India. It needs sellers with their own products, stock, orders and payouts; an approval step before a product goes live; per-seller packages; Indian tax rules (GST, TCS, invoices); OTP sign-in; Razorpay; and the same engine reused for future brands. It must be secure and maintainable by a very small team using Claude Code.

## Options

1. **WordPress + WooCommerce + Dokan:** fast to start, many plugins. Large plugin attack surface, PHP plugin sprawl, multi-vendor logic owned by a third-party plugin, hard to test and hard to reuse cleanly for another brand.
2. **Hosted SaaS (Shopify + marketplace app):** little to run. Monthly and per-sale fees, marketplace features limited by the app, little control over seller payouts, tax documents and data location.
3. **Medusa 2.x (Node/TypeScript) + Next.js storefront:** open-source, modular commerce engine with modules, workflows (with compensation), links, subscribers and jobs; admin dashboard included; sales channels for multiple brands. We write and own the marketplace logic.
4. **Fully custom backend:** total control, but we would rebuild cart, orders, pricing, inventory and admin from scratch.

## Decision

Use **Medusa 2.x** (backend, worker and admin) with a **Next.js** storefront that also hosts Seller Centre, in one Turborepo, self-hosted with PostgreSQL and Valkey.

## Consequences

- We build the marketplace parts ourselves as custom modules (seller, approval, payouts, batches and others in [backend-schema.md](../backend-schema.md)). That is more work than a plugin, but we own and test it.
- One language (TypeScript) across backend, admin extensions and storefront.
- Every outside service goes behind a Medusa provider or our own interface, so vendors can change.
- We depend on Medusa's release pace. Upgrades are planned by hand (for example the 2.23 move needs a React 19 admin); Dependabot ignores `@medusajs/*` version bumps but still raises security fixes.
- We run our own infrastructure (Oracle VM, Cloudflare), so hardening, backups and monitoring are on us (Sprints 6–7).
