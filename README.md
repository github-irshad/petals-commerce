# Selected by Mike (petals-commerce)

A curated fashion and beauty marketplace: menswear, womenswear, footwear, bags, accessories, skin care, hair care and fabrics, hand-picked by Mike and sold by verified sellers. Built on **Medusa 2.x** (backend, admin) and **Next.js** (storefront and Seller Centre), as one engine that can run more brands later.

Private repository. Not yet public: release happens after the multi-vendor and influencer features are finished.

## Docs

| Doc | What it covers |
|---|---|
| [docs/PRD.md](docs/PRD.md) | What we're building and why, scope, key rules |
| [docs/app-flow.md](docs/app-flow.md) | Every screen and step for shoppers, sellers and admin |
| [docs/architecture.md](docs/architecture.md) | System design, modules, providers, environments |
| [docs/backend-schema.md](docs/backend-schema.md) | Custom modules, entities, links and indexes |
| [docs/frontend-guidelines.md](docs/frontend-guidelines.md) | Design tokens, components, breakpoints, UI states |
| [docs/plan.md](docs/plan.md) | Sprint plan (copy of the Notion board) |
| [CLAUDE.md](CLAUDE.md) | Working rules: security, backend, performance, UI |
| [petals/AGENTS.md](petals/AGENTS.md) | Monorepo layout, commands, where code goes |

## Stack

| Part | Tech |
|---|---|
| Backend | Medusa 2.x on Node 22, TypeScript (`petals/apps/backend`) |
| Storefront + Seller Centre | Next.js App Router, React, Tailwind (`petals/apps/storefront`) |
| Admin | Medusa dashboard at `/app`, with our widgets and routes |
| Data | PostgreSQL 17 · Valkey 8 · S3-compatible storage (MinIO locally, Cloudflare R2 later) |
| Tooling | Turborepo with npm workspaces, ESLint, TypeScript, Jest |
| CI | GitHub Actions: lint, typecheck, tests, gitleaks, OSV-Scanner; Dependabot |

## Run it locally

You need Node 22, npm and Docker.

```bash
cp .env.example .env              # then fill in values
docker compose up -d              # Postgres :5433, Valkey :6379, MinIO :9100 (console :9101)
cd petals && npm install
npm run dev                       # backend :9000 (admin /app), storefront :8000
```

Checks (the same ones CI runs):

```bash
cd petals
npm run lint && npm run typecheck && npm run test
```

The package manager is **npm**. Don't add another lockfile.

## Repository layout

```text
petals-commerce/
├── .github/            CI, OSV-Scanner, Dependabot, PR template
├── docs/               PRD, app flow, architecture, schema, guidelines, plan, ADRs
├── docker-compose.yml  Postgres, Valkey, MinIO for local dev
├── Graphics/           Brand assets (logos, favicons, social image)
└── petals/             Turborepo (npm workspaces)
    ├── apps/backend/      Medusa server, worker and admin extensions
    └── apps/storefront/   Next.js storefront (+ Seller Centre)
```

## How we work

- Work comes from the Notion sprint board in build order (see [docs/plan.md](docs/plan.md)).
- Short-lived branch from `develop` → pull request into `develop`. Merge only when CI is green.
- Conventional commits (`feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `test:`, `refactor:`) and the PR template.
- Hard-to-reverse decisions get an ADR in `docs/adr/`.
- Secrets live only in `.env` files and the server's secret store, never in Git.
