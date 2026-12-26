# CLAUDE.md — Selected by Mike (petals-commerce)

Curated fashion and beauty marketplace on Medusa 2.x and Next.js. Read these first:

- [docs/PRD.md](docs/PRD.md): what we're building and why
- [docs/app-flow.md](docs/app-flow.md): every screen and step
- [docs/architecture.md](docs/architecture.md): system design, modules, environments
- [docs/frontend-guidelines.md](docs/frontend-guidelines.md): design tokens, components, breakpoints, UI states
- [docs/lifecycles.md](docs/lifecycles.md): every status and allowed move (order, package, delivery, payment, return, refund, claim, stock)
- [docs/deploy.md](docs/deploy.md): how a release reaches the server, and how to go back
- [docs/api/openapi.json](docs/api/openapi.json): spec for our custom API routes
- [petals/AGENTS.md](petals/AGENTS.md): Medusa monorepo layout, commands, where code goes, off-limits paths. **Follow it for all code under `petals/`.**

## How we work

- **Pick work from the Notion sprint board** (*🏃 E-Commerce Sprint Board*, *Work order* view): build order first, then priority. Don't jump ahead of the sprint order without asking.
- **Design source of truth:** the *Selected by Mike — Storefront Pages* design canvas and the *Selected by Mike* design system (Claude artifacts). Brand master files are in `brand/selected-by-mike/` (copies used by the storefront are in `petals/apps/storefront/public/brand/` and `src/app/`); follow its README (ink `#1A1714`, ivory `#F7F5F0`, wordmark at least 24 px tall).
- **Branches:** short-lived branch from `develop` → PR into `develop`. Merge only when CI is green. Nothing is pushed straight to `develop`.
- **Batches (decided 17 Dec 2026):** to save CI time, 2–4 related cards go in one batch: `batch/<name>` from `develop`; each card on its own branch off it (`feat/ec-<id>-…`), merged back with `git merge --no-ff` so each card stays one revertable merge commit; lint, typecheck, tests and `/security-review` per card; one PR batch → `develop` listing every card, merged with a merge commit (not squash).
- **Commits and PR titles:** conventional commits (`feat:`, `fix:`, `chore:`, `docs:`, `ci:`, `test:`, `refactor:`). Fill in the PR template.
- **Definition of Done:** CI green (lint, typecheck, tests, browser tests, OSV-Scanner, gitleaks), integration tests for new endpoints, docs updated, no secrets in code, works with `docker compose up` locally.
- **Decisions** that are hard to reverse get an ADR in `docs/adr/`.
- **Critique every plan before agreeing.** Point out risks, flaws and simpler alternatives.
- Run `/security-review` after every AI code change, not only before launch.

## Local setup

```bash
cp .env.example .env              # then fill in values
docker compose up -d              # Postgres :5433, Valkey :6379, MinIO :9100 (console :9101), Mailpit :8025 (catches email)
cd petals && npm install
npm run dev                       # backend :9000 (admin /app), storefront :8000
npm run lint && npm run typecheck && npm run test
npm run check:unused              # files and packages nothing uses (Knip)
npm run test:e2e -w @dtc/storefront   # browser tests, own database and ports
```

The package manager is **npm** (see `petals/package.json`). Never add another lockfile.

## Security rules

### Ownership

- **Every query on customer data checks ownership.** A customer sees only their own orders, addresses, wishlist, returns, tickets and profile.
- **Every query on seller data checks ownership.** A seller user sees only their own products, stock, orders, returns, claims and payouts. This applies now (seller model, Sprint 1), not later.
- Order, invoice and return numbers shown to customers are sequential. Every lookup must check the record belongs to the signed-in customer or seller. Never rely on hard-to-guess IDs.

### Auth

- Use Medusa auth. Tokens go in HTTP-only, secure cookies, never `localStorage`.
- Shoppers sign in with **mobile + one-time code** (no passwords): resend timer, 3 wrong tries then a 15-minute lock, short-lived tokens.
- Rate-limit sign-in, OTP send/verify, sign-up and checkout. Use Turnstile on public forms (sign-in, newsletter, request a product, seller sign-up, tickets).
- Admin accounts use 2FA (plus Cloudflare Access when deployed). Seller accounts use two-step login. Where passwords exist (affiliates later), enforce a minimum strength rule.

### Input and output

- Validate every input server-side with Zod (Medusa middlewares). Whitelist the fields an update can change; never save the whole request body.
- No SQL string concatenation. Use the query builder or parameterised queries.
- Sanitise seller-supplied rich text and HTML before rendering.
- No stack traces or raw error codes to users. Send errors to Sentry and show a friendly state.
- CORS allows only our own domains per environment.

### Payments and orders

- Verify every payment provider's webhook signatures.
- Use idempotency keys on order placement, payment webhooks and seller payouts.
- Never reserve stock on add-to-cart, only at checkout. Cap items per cart and active sessions per account.
- Issued invoices are frozen. Corrections go through credit notes.

### Files and secrets

- Secrets live only in env variables, never in Git or client bundles. `.env` files are gitignored. Document new variables in `.env.example` or `.env.template`.
- File uploads: check type and size, re-encode images, never trust file names.
- Storage is private for invoices, KYC and GST documents, bank details and lab report originals. Only product images are public.

### External services

- Every outside service (payments, shipping, notifications, OTP, storage, KYC) sits behind an adapter or provider module. Custom modules call our own interfaces, never vendor APIs directly. Never assume one vendor: several providers can be active at once (ADR-003).
- Every external API call has a timeout.

## Backend rules (Medusa)

- Business logic goes in **workflows**, with compensation for anything that can fail halfway. Data goes in **modules**, cross-module relations in **links**, and side effects in **subscribers** and **jobs**.
- Prefix custom API routes with **`/v1`** (e.g. `/store/v1/...`, `/admin/v1/...`, `/seller/v1/...`). Built-in `/store` and `/admin` routes follow Medusa's own versioning.
- Every new or changed custom route updates `docs/api/openapi.json` in the same PR (`npm run check:openapi`, also in CI).
- Status changes follow `docs/lifecycles.md`; a move it doesn't allow is rejected.
- **Never hard-code product attributes.** Use category attribute sets.
- Products, orders, stock and payouts carry their **seller**. Brand-specific behaviour reads from the brand's sales channel and `brand-config`.
- Migrations must be backward-compatible: add first, remove in a later release, so the previous version still runs after a rollback. Never rewrite a migration that may have run.
- Slow tasks (emails, notifications, reports) go to background jobs on the worker.

## Performance rules

- No N+1 queries. Fetch relations in one query and select only the columns you need.
- Index custom tables and common filters (order status, `customer_id`, sales channel, `seller_id`, payout status).
- Paginate every list (20–50 per page).
- Server-render product, category and seller pages.
- Always use the Next.js `Image` component (WebP/AVIF, fixed sizes, lazy load).
- Use dynamic imports for heavy components (galleries, editors, charts). Load third-party scripts with `next/script` after the page.
- Self-host fonts with `next/font` and limit font weights.
- Debounce search. Run independent requests in parallel.
- Use optimistic UI for add to bag.
- Carts live on the server, linked to the customer. Merge the guest cart into the account cart at sign-in.

## UI rules

- Every shopper and seller screen handles all UI states: empty, loading, error, no internet, slow network, no results, permission denied, session expired, inline form validation and success. Never show a blank screen or a raw error code. Use the shared state components.
- Design breakpoints: 360, 393, 412, 690, 820, 1180, 1440 (fluid).
- Brand wording: "Hand-picked by Mike" and "Verified sellers". Never "checked by Mike".
- Products keep their own brand names. We curate; we never rebrand.
