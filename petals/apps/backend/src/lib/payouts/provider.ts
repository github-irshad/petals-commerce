/*
 * Payout providers (#121, ADR-003): the ledger asks a PayoutProvider to pay
 * and never calls a bank or payment company itself. Only `manual` exists: it
 * records the payout and moves no money; our team pays by bank transfer and
 * marks it paid in admin with the bank's reference. A provider that calls a
 * vendor must use `payout_id` as its idempotency key and a timeout on every
 * call, and going live with one needs Irshad's go.
 */

export interface PayoutProvider {
  id: string
  /** Starts paying. `scheduled` = waiting for a person; `processing` = the provider has it. */
  send(input: { payout_id: string; seller_id: string; amount: number; bank_account_id: string }): Promise<{ status: "scheduled" | "processing"; reference: string | null }>
}

export const manualPayoutProvider: PayoutProvider = {
  id: "manual",
  send: async () => ({ status: "scheduled", reference: null }),
}

const PROVIDERS: Record<string, PayoutProvider> = { [manualPayoutProvider.id]: manualPayoutProvider }

/** The provider new payouts go through. */
export const activePayoutProvider = manualPayoutProvider
export const payoutProvider = (id: string) => PROVIDERS[id] ?? manualPayoutProvider
