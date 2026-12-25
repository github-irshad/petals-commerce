import type { MiddlewareRoute } from '@medusajs/framework/http'
import { authenticate } from '@medusajs/framework/http'
import { rateLimit } from '../lib/rate-limit'

const MIN = 60 * 1000

/** GST invoices (#90). Spread into src/api/middlewares.ts. Admin routes are covered by Medusa's admin auth and two-step sign-in. */
export const invoiceRoutes: MiddlewareRoute[] = [
  {
    method: ['GET'],
    matcher: '/store/v1/orders/:id/packages/:packageId/invoice',
    middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-package-invoice', windowMs: MIN, max: 20 })],
  },
  {
    method: ['POST'],
    matcher: '/admin/v1/packages/:id/invoice',
    middlewares: [rateLimit({ name: 'admin-package-invoice', windowMs: MIN, max: 30 })],
  },
]
