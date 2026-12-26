# Load test

`petals/apps/backend/load/shop.js` (#51) plays shop visits against the backend: shop page, category, search, one product (with its extras, attributes and delivery check), new bag, add to bag, open bag and its delivery. One visit is 11 requests. It sends requests to the backend directly, so it measures the API without the storefront's cache; real traffic is lighter.

## Budget

95% of requests must finish within this time, with under 1% failures. k6 exits with an error otherwise.

| Requests | Limit |
|---|---|
| Shop and category lists, search | 500 ms |
| Product page data | 300 ms |
| Delivery checks | 300 ms |
| Bag (create, add, open) | 800 ms |

## Run it

Use a throwaway database, never the live shop (the script refuses other hosts unless `ALLOW_REMOTE=true`). Each run leaves one bag per visit behind.

```bash
cd petals/apps/backend
# DATABASE_URL must point at the throwaway database for these
npx medusa db:migrate
DEMO_COPIES=35 npx medusa exec ./src/scripts/seed-sbm-demo.ts   # about 500 products
npx medusa build
# then start it from .medusa/server with STOREFRONT_PROXY_SECRET set

docker run --rm -i -e BASE_URL=http://host.docker.internal:9000 -e PUBLISHABLE_KEY=pk_... -e PROXY_SECRET=... -e RATE=5 \
  grafana/k6:2.4.0 run - < load/shop.js
```

## Results

26 Dec 2026, a developer laptop (10 cores) that also ran the database and k6; one backend process doing server and worker; 490 products; the built backend.

| Visits a second | Requests a second | Lists p95 | Search p95 | Product p95 | Delivery p95 | Bag p95 | Result |
|---|---|---|---|---|---|---|---|
| 5 | 54 | 66 ms | 56 ms | 134 ms | 118 ms | 600 ms | Within budget |
| 10 | 57 | 367 ms | 332 ms | 1.6 s | 1.2 s | 7.1 s | Over budget, no failed requests |

One process tops out at about 55 requests a second of this mix, and the bag is what slows down first. That is roughly 18,000 full visits an hour, each adding to a bag. The server is a smaller machine, so run it again on staging before launch: that number decides how many server processes to start.
