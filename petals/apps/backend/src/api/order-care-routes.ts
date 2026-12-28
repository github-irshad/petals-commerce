import type { MedusaNextFunction, MedusaRequest, MedusaResponse, MiddlewareRoute } from '@medusajs/framework/http'
import { authenticate, validateAndTransformBody, validateAndTransformQuery } from '@medusajs/framework/http'
import { ContainerRegistrationKeys, MedusaError } from '@medusajs/framework/utils'
import { AdminCancelPackage, DecideCancellation, ListCancellations, ShopperCancelPackage } from '../lib/order-care/cancel'
import { ListRefusalCharges, WaiveRefusalCharge } from '../lib/order-care/refusals'
import { ListPackageRefunds } from '../lib/order-care/refunds'
import { AppealReturn, CreateReturn, ListReturns, MarkPayoutPaid, MoveReturn } from '../lib/order-care/returns'
import { documentUpload } from './uploads'
import { rateLimit } from '../lib/rate-limit'
import { ORDER_GROUP_MODULE } from '../modules/order-group'
import type OrderGroupModuleService from '../modules/order-group/service'

const MIN = 60 * 1000

/**
 * Medusa's own "Cancel order" refunds the whole payment of the order it is
 * on, which for a grouped checkout (ADR-007) is the archived checkout record
 * holding every seller's money, and refunds nothing for a seller order (no
 * payment of its own). Grouped orders are cancelled per package through
 * /admin/v1/packages/:id/cancel instead (the order page panel).
 */
export async function noMedusaCancelOnGroupedOrders(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const groups = req.scope.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
    const id = String(req.params.id ?? '')
    const [asPackage, asCheckout] = await Promise.all([
      groups.listPaymentAllocations({ order_id: id }, { select: ['id'], take: 1 }),
      groups.listOrderGroups({ checkout_order_id: id }, { select: ['id'], take: 1 }),
    ])
    if (asPackage.length || asCheckout.length) {
      return next(new MedusaError(MedusaError.Types.NOT_ALLOWED, 'This order is grouped by seller. Cancel each package from the "Package" panel on its order page, so its share is refunded.'))
    }
    next()
  } catch (e) {
    next(e)
  }
}

/**
 * Medusa's own admin refund on a grouped order's payment would move money no
 * package refund accounts for (the per-package cap, ADR-004). Refunds on
 * grouped orders go through package cancellations and returns instead.
 */
export async function noMedusaRefundOnGroupedOrders(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: payments } = await query.graph({ entity: 'payment', fields: ['payment_collection_id'], filters: { id: String(req.params.id ?? '') } })
    const collection = (payments[0] as { payment_collection_id?: string } | undefined)?.payment_collection_id
    if (collection) {
      const { data: links } = await query.graph({ entity: 'order_payment_collection', fields: ['order_id'], filters: { payment_collection_id: collection } })
      const orderIds = (links as { order_id: string }[]).map((l) => l.order_id)
      const groups = req.scope.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
      if (orderIds.length && (await groups.listOrderGroups({ checkout_order_id: orderIds }, { select: ['id'], take: 1 })).length) {
        return next(new MedusaError(MedusaError.Types.NOT_ALLOWED, 'This payment belongs to an order grouped by seller. Refund it by cancelling the package or through its return, so each seller\'s share stays right.'))
      }
    }
    next()
  } catch (e) {
    next(e)
  }
}

/** Medusa's own store return (POST /store/returns) skips the window, hygiene and photo rules: returns go through /store/v1 only (#45). */
export function noMedusaStoreReturns(_req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  next(new MedusaError(MedusaError.Types.NOT_ALLOWED, 'Start a return from your order page.'))
}

/** Cancellations and refunds (#44). Spread into src/api/middlewares.ts. */
export const orderCareRoutes: MiddlewareRoute[] = [
  {
    method: ['POST'],
    matcher: '/store/v1/orders/:id/packages/:packageId/cancel',
    middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-package-cancel', windowMs: MIN, max: 10 }), validateAndTransformBody(ShopperCancelPackage)],
  },
  {
    method: ['POST'],
    matcher: '/admin/orders/:id/cancel',
    middlewares: [noMedusaCancelOnGroupedOrders],
  },
  {
    method: ['POST'],
    matcher: '/admin/payments/:id/refund',
    middlewares: [noMedusaRefundOnGroupedOrders],
  },
  {
    method: ['POST'],
    matcher: '/admin/v1/packages/:id/cancel',
    middlewares: [validateAndTransformBody(AdminCancelPackage)],
  },
  {
    method: ['GET'],
    matcher: '/admin/v1/package-cancellations',
    middlewares: [validateAndTransformQuery(ListCancellations, {})],
  },
  {
    method: ['POST'],
    matcher: '/admin/v1/package-cancellations/:id',
    middlewares: [validateAndTransformBody(DecideCancellation)],
  },
  {
    method: ['GET'],
    matcher: '/admin/v1/package-refunds',
    middlewares: [validateAndTransformQuery(ListPackageRefunds, {})],
  },
  // Refused cash on delivery (#271)
  {
    method: ['GET'],
    matcher: '/admin/v1/refusal-charges',
    middlewares: [validateAndTransformQuery(ListRefusalCharges, {})],
  },
  {
    method: ['POST'],
    matcher: '/admin/v1/refusal-charges/:id/waive',
    middlewares: [validateAndTransformBody(WaiveRefusalCharge)],
  },
  // Returns (#183, #45)
  {
    method: ['POST'],
    matcher: '/store/returns',
    middlewares: [noMedusaStoreReturns],
  },
  {
    method: ['GET'],
    matcher: '/store/v1/orders/:id/packages/:packageId/return-options',
    middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-return-options', windowMs: MIN, max: 60 })],
  },
  {
    method: ['POST'],
    matcher: '/store/v1/orders/:id/packages/:packageId/returns',
    middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-return-create', windowMs: 60 * MIN, max: 10 }), validateAndTransformBody(CreateReturn)],
  },
  {
    method: ['POST'],
    matcher: '/store/v1/returns/:id/cancel',
    middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-return-cancel', windowMs: MIN, max: 10 })],
  },
  {
    method: ['POST'],
    matcher: '/store/v1/returns/:id/appeal',
    middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-return-appeal', windowMs: MIN, max: 5 }), validateAndTransformBody(AppealReturn)],
  },
  {
    method: ['POST'],
    matcher: '/store/v1/return-photos',
    bodyParser: false,
    middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-return-photo', windowMs: 60 * MIN, max: 40 }), documentUpload],
  },
  {
    method: ['GET'],
    matcher: '/store/v1/return-photos/:id',
    middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-return-photo-view', windowMs: MIN, max: 120 })],
  },
  {
    method: ['GET'],
    matcher: '/admin/v1/returns',
    middlewares: [validateAndTransformQuery(ListReturns, {})],
  },
  {
    method: ['POST'],
    matcher: '/admin/v1/returns/:id/status',
    middlewares: [validateAndTransformBody(MoveReturn)],
  },
  {
    method: ['POST'],
    matcher: '/admin/v1/package-refunds/:id/paid',
    middlewares: [validateAndTransformBody(MarkPayoutPaid)],
  },
]
