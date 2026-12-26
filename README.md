# Selected by Mike (petals-commerce)

A curated fashion and beauty marketplace: menswear, womenswear, footwear, bags, accessories, skin care, hair care and fabrics, hand-picked by Mike and sold by verified sellers. Built on **Medusa 2.x** (backend, admin) and **Next.js** (storefront and Seller Centre), as one engine that can run more brands later.

Private repository. Not yet public: release happens after the multi-vendor and influencer features are finished.

## Docs

| Doc | What it covers |
|---|---|
| [docs/PRD.md](docs/PRD.md) | What we're building and why, scope, key rules |
| [docs/app-flow.md](docs/app-flow.md) | Every screen and step for shoppers, sellers and admin |
| [docs/architecture.md](docs/architecture.md) | System design, modules, providers, environments |
| [docs/backend-schema.md](docs/backend-schema.md) | Custom modules, entities, links, indexes and the ERD |
| [docs/lifecycles.md](docs/lifecycles.md) | Order, package, delivery, payment, return, refund, claim and stock statuses |
| [docs/api/openapi.json](docs/api/openapi.json) | OpenAPI spec for our custom `/store/v1`, `/admin/v1` and `/seller/v1` routes |
| [docs/backups.md](docs/backups.md) | Database backups, the restore check and real recovery |
| [docs/load-test.md](docs/load-test.md) | Load test, response-time budget and results |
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
| CI | GitHub Actions: lint, typecheck, unit and integration tests, gitleaks, OSV-Scanner, Claude security review; Dependabot |

## Run it locally

You need Node 22, npm and Docker.

```bash
cp .env.example .env              # then fill in values
docker compose up -d              # Postgres :5433, Valkey :6379, MinIO :9100 (console :9101), Mailpit :8025 (catches email)
cd petals && npm install
npm run dev                       # backend :9000 (admin /app), storefront :8000
```

Checks (the same ones CI runs):

```bash
cd petals
npm run lint && npm run typecheck && npm run test
```

Integration tests boot Medusa against a throwaway database on the local Postgres. Copy `petals/apps/backend/.env.test.template` to `.env.test`, fill in the database user and password from your root `.env`, then:

```bash
cd petals
npm run test:integration
```

A new database starts with no products or sellers. Demo catalogue for local work (14 products across the launch categories, owned by a "Demo seller"; refused when `NODE_ENV=production`):

```bash
cd petals/apps/backend
npx medusa db:migrate
npx medusa exec ./src/scripts/seed-sbm-demo.ts
```

To read the API spec, open **http://localhost:9000/docs** while the backend runs: a Swagger page for `docs/api/openapi.json`. It is on by default only on your machine; a deployed backend (staging, production) serves it only with `API_DOCS_ENABLED=true`, behind Cloudflare Access. The file also opens in any OpenAPI viewer. `npm run check:openapi -w @dtc/backend` (from `petals/`) checks that every custom route is in it.

The package manager is **npm**. Don't add another lockfile.

## Claude Code setup

The repo's `.claude/settings.json` turns on these plugins for everyone who opens the project in Claude Code (you'll be asked to trust the folder and install them the first time):

| Plugin | What it adds |
|---|---|
| `superpowers` | Brainstorming, planning, TDD and systematic debugging skills |
| `security-guidance` | Security warnings on edits and a review of Claude's changes |
| `frontend-design` | Frontend design skill for building UI |
| `marketing-skills` (marketplace `coreyhaines31/marketingskills`) | Copywriting, SEO, launch and growth skills |
| `context7` | Current library docs (Medusa, Next.js and others) through MCP |
| `playwright` | Browser automation through MCP, for checking pages and E2E work |
| `github` | GitHub MCP: issues, PRs, Actions |
| `notion` | Notion MCP: the sprint board and plan pages |

Sign-ins, once per machine:

- **Context7 and Notion:** run `/mcp` in Claude Code and sign in to each.
- **GitHub:** create a fine-grained personal access token limited to this repository and export it as `GITHUB_PERSONAL_ACCESS_TOKEN` in your shell profile (`~/.zshrc`). Never put it in `.env` or commit it.

gstack is not included: it is not a plugin and installs by running its own setup script, so add it by hand only if you need it.

## Repository layout

```text
petals-commerce/
├── .github/            CI, OSV-Scanner, Dependabot, PR template
├── docs/               PRD, app flow, architecture, schema, guidelines, plan, ADRs
├── docker-compose.yml  Postgres, Valkey, MinIO for local dev
├── brand/              Brand master files (logos, favicons, social image)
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
