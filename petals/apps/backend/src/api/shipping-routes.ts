import type { MedusaNextFunction, MedusaRequest, MedusaResponse, MiddlewareRoute } from '@medusajs/framework/http'
import { validateAndTransformBody, validateAndTransformQuery } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import { AdminBookCourier } from '../lib/shipping/booking'
import { AdminShipPackage, AdminShipmentStep } from '../lib/shipping/package-shipment'
import { ListParcelProblems } from '../lib/shipping/parcel-problems'
import { ORDER_GROUP_MODULE } from '../modules/order-group'
import type OrderGroupModuleService from '../modules/order-group/service'

/**
 * Medusa's own "Mark as shipped" and "Mark as delivered" on a grouped order
 * would skip the courier details, the package status and its allowed moves
 * (#91, lifecycles §2). Packages are shipped and moved from the "Shipping"
 * panel on the order page instead. Packing (creating a fulfilment) stays.
 */
export async function noMedusaShippingOnGroupedOrders(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const groups = req.scope.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
    const id = String(req.params.id ?? '')
    const [asPackage, asCheckout] = await Promise.all([
      groups.listPaymentAllocations({ order_id: id }, { select: ['id'], take: 1 }),
      groups.listOrderGroups({ checkout_order_id: id }, { select: ['id'], take: 1 }),
    ])
    if (asPackage.length || asCheckout.length) {
      return next(new MedusaError(MedusaError.Types.NOT_ALLOWED, 'This order is grouped by seller. Ship it and move its delivery steps from the "Shipping" panel on its order page.'))
    }
    next()
  } catch (e) {
    next(e)
  }
}

/** Package shipping and tracking (#91). Spread into src/api/middlewares.ts. */
export const shippingRoutes: MiddlewareRoute[] = [
  {
    method: ['POST'],
    matcher: '/admin/orders/:id/fulfillments/:fulfillment_id/shipments',
    middlewares: [noMedusaShippingOnGroupedOrders],
  },
  {
    method: ['POST'],
    matcher: '/admin/orders/:id/fulfillments/:fulfillment_id/mark-as-delivered',
    middlewares: [noMedusaShippingOnGroupedOrders],
  },
  {
    method: ['POST'],
    matcher: '/admin/v1/packages/:id/shipment',
    middlewares: [validateAndTransformBody(AdminShipPackage)],
  },
  {
    method: ['POST'],
    matcher: '/admin/v1/packages/:id/shipment/events',
    middlewares: [validateAndTransformBody(AdminShipmentStep)],
  },
  {
    method: ['POST'],
    matcher: '/admin/v1/packages/:id/shipment/booking',
    middlewares: [validateAndTransformBody(AdminBookCourier)],
  },
  {
    method: ['GET'],
    matcher: '/admin/v1/parcel-problems',
    middlewares: [validateAndTransformQuery(ListParcelProblems, {})],
  },
]
