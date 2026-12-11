# ADR-003: Provider-neutral integrations, several providers at once

- **Status:** Accepted
- **Date:** 2026-12-11
- **Board task:** —

## Context

Payments, shipping, messaging (OTP, order updates), email, KYC checks and file storage all depend on outside companies. Prices, coverage, COD rules and reliability differ between them and change over time. The owner wants to try different vendors, and run more than one at a time (for example two shipping aggregators by pincode, or SMS with WhatsApp as fallback).

## Options

1. **Pick one vendor per concern and code against it:** fastest to start, but every switch is a rewrite and only one can run at a time.
2. **Our own interface per concern, vendors as interchangeable providers:** a little more work up front; any number of providers can be registered and chosen per region, method, seller or pincode.

## Decision

Option 2. Every outside service sits behind our own interface, using Medusa's provider system where it exists (payment, fulfillment, notification, file, tax) and our own module interface where it doesn't (KYC, OTP channel). Business code never imports a vendor SDK. Several providers of the same kind can be active at once, and which one is used is configuration, not code.

## Consequences

- Vendor names appear only inside their provider folder and in config, never in workflows, routes or the storefront.
- Each provider has a timeout, retries where safe, verifies webhook signatures and is idempotent.
- Choosing which provider to use (per region, payment method, seller, pincode) is a small rule layer we own.
- Tests use fake providers, so CI never calls a real vendor.
