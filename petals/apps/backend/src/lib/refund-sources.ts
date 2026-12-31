import { razorpayRefundSource } from "../modules/payment-razorpay/refunds"
import type { RefundStatusSource } from "./refund-status"

/** Every payment provider whose refunds can finish, or fail, after they were accepted (ADR-003). */
export const refundSources = (): RefundStatusSource[] => [razorpayRefundSource()].filter((s): s is RefundStatusSource => !!s)
