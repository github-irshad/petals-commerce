import { validateAndTransformBody, validateAndTransformQuery, type MiddlewareRoute } from "@medusajs/framework/http"
import { AdminCreditFees, AdminFeeDocumentsQuery, SellerFeeDocumentsQuery } from "../lib/fee-invoices/issue"
import { AdminOrderProfitQuery } from "../lib/order-profit/view"
import { AdminMovePayout, AdminPayoutAdjustment, AdminPayoutsQuery, SellerPayoutsQuery } from "../lib/payouts/view"
import { rateLimit } from "../lib/rate-limit"

const MIN = 60 * 1000

/** Payout ledger (#121), fee invoice (#123) and order profit (#203) routes. Seller and admin sign-in are set for every /seller/v1 and /admin route in middlewares.ts. */
export const payoutRoutes: MiddlewareRoute[] = [
  { method: ["GET"], matcher: "/seller/v1/payouts", middlewares: [rateLimit({ name: "seller-payouts", windowMs: MIN, max: 60 }), validateAndTransformQuery(SellerPayoutsQuery, {})] },
  { method: ["GET"], matcher: "/seller/v1/payouts/:id/statement", middlewares: [rateLimit({ name: "seller-payout-statement", windowMs: MIN, max: 30 })] },
  { method: ["GET"], matcher: "/admin/v1/payouts", middlewares: [validateAndTransformQuery(AdminPayoutsQuery, {})] },
  { method: ["POST"], matcher: "/admin/v1/payouts/:id/status", middlewares: [validateAndTransformBody(AdminMovePayout)] },
  { method: ["POST"], matcher: "/admin/v1/payout-adjustments", middlewares: [validateAndTransformBody(AdminPayoutAdjustment)] },
  { method: ["GET"], matcher: "/seller/v1/fee-documents", middlewares: [rateLimit({ name: "seller-fee-documents", windowMs: MIN, max: 60 }), validateAndTransformQuery(SellerFeeDocumentsQuery, {})] },
  { method: ["GET"], matcher: "/seller/v1/fee-documents/:id/pdf", middlewares: [rateLimit({ name: "seller-fee-document-pdf", windowMs: MIN, max: 30 })] },
  { method: ["GET"], matcher: "/admin/v1/fee-documents", middlewares: [validateAndTransformQuery(AdminFeeDocumentsQuery, {})] },
  { method: ["POST"], matcher: "/admin/v1/fee-documents/:id/credit", middlewares: [validateAndTransformBody(AdminCreditFees)] },
  { method: ["GET"], matcher: "/admin/v1/order-profit", middlewares: [validateAndTransformQuery(AdminOrderProfitQuery, {})] },
]
