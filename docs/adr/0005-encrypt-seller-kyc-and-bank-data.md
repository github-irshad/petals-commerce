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
