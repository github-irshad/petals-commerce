/** The shopper-facing order number (ADR-004): SBM-1001 for the first checkout. */
export const groupNumber = (displayId: number) => `SBM-${1000 + Number(displayId)}`
