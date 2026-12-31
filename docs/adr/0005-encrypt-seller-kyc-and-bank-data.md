# ADR-005: App-level encryption for seller KYC and bank data

- **Status:** Accepted
- **Date:** 2026-12-12
- **Board task:** #97 (seller sign-up API); closes the open point in backend-schema §8

## Context

Seller sign-up stores GSTIN, PAN and bank account numbers. CLAUDE.md requires bank details and KYC data to be encrypted and readable only by the onboarding role. We also need to spot the same GSTIN or PAN on two seller accounts (repeat accounts) without reading the plain values.

## Options

1. **Postgres `pgcrypto`:** encryption in SQL. The key has to reach the database in queries and can end up in logs; harder to use through Medusa's ORM.
2. **Application-level AES-256-GCM** in a small helper, key from an environment variable; a keyed HMAC for lookups.
3. **External KMS / vault per value:** strongest, but a network call per read and a new dependency before launch.

## Decision

Option 2. `src/lib/sensitive-data.ts` encrypts with AES-256-GCM (random IV, auth tag) using `SELLER_DATA_KEY` (32 bytes, base64, from the secret store). Each sensitive field is stored as ciphertext plus an HMAC lookup hash and the last 4 characters for display. APIs return only the last 4. Values are decrypted only where a person with the onboarding role needs them (verification queue, payouts).

## Consequences

- A database dump alone does not reveal GSTIN, PAN or account numbers.
- Losing `SELLER_DATA_KEY` makes the data unreadable; it is backed up in the secret store, never in Git.
- Rotating the key needs a re-encryption job (values carry a `v1:` version prefix so a `v2` key can be added).
- Can move to a KMS later behind the same helper.

## Note, 31 December 2026 (#281): the GSTIN is shown to shoppers

E-Commerce Rules 6(5), as amended from 1 January 2027, ask sellers to show a government number such as the GSTIN before a purchase. The decision above stays: the GSTIN is still stored encrypted. It is now also decrypted for shoppers, only in `src/lib/seller-public.ts`, for the product page and the shopper's own order. That file lists every seller field the shop may show. PAN, account numbers and the owner's own phone and email are not among them.

A GSTIN contains the holder's PAN (characters 3 to 12), so showing one shows the other. We accept this: the GSTIN is already printed on every invoice and can be looked up on the government's GST portal. For a seller with an MSME (Udyam) number, whether that number alone would be enough is a question for the lawyer, as is which address a seller who works from home must show.
