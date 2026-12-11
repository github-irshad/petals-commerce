import {
  authenticate,
  configureStoreSearch,
  defineMiddlewares,
  validateAndTransformBody,
  validateAndTransformQuery,
} from '@medusajs/framework/http'
import { AdminUpdateBrandConfig } from './admin/v1/brand-configs/validators'
import {
  AdminCreateSeller,
  AdminCreateSellerUser,
  AdminListQuery,
} from './admin/v1/sellers/validators'
import { SellerListQuery } from './seller/v1/validators'
import { AdminSetProductAttributes } from './admin/v1/products/validators'
import { SELLER_ACTOR } from '../lib/seller-context'
import { z } from '@medusajs/framework/zod'

// The product index declares filterable `status` and `sales_channel_ids`, so
// the route narrows it to published products in the key's sales channels.
export default defineMiddlewares({
  routes: [
    {
      method: ['POST'],
      matcher: '/store/search',
      middlewares: [
        configureStoreSearch({
          allowed_indexes: {
            product: true,
          },
        }),
      ],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/brand-configs/:id',
      middlewares: [validateAndTransformBody(AdminUpdateBrandConfig)],
    },
    // Every product belongs to a seller: the admin product API accepts
    // additional_data.seller_id (enforced in workflows/hooks/product-seller.ts).
    {
      method: ['POST'],
      matcher: '/admin/products',
      additionalDataValidator: {
        seller_id: z.string().startsWith('sel_').optional(),
      },
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/products/:id/attributes',
      middlewares: [validateAndTransformBody(AdminSetProductAttributes)],
    },
    // Sellers (admin)
    {
      method: ['GET'],
      matcher: '/admin/v1/sellers',
      middlewares: [validateAndTransformQuery(AdminListQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/sellers',
      middlewares: [validateAndTransformBody(AdminCreateSeller)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/sellers/:id/users',
      middlewares: [validateAndTransformBody(AdminCreateSellerUser)],
    },
    // Seller Centre API: every route needs a signed-in seller user.
    {
      matcher: '/seller/v1*',
      middlewares: [authenticate(SELLER_ACTOR, ['session', 'bearer'])],
    },
    {
      method: ['GET'],
      matcher: '/seller/v1/products',
      middlewares: [validateAndTransformQuery(SellerListQuery, {})],
    },
    {
      method: ['GET'],
      matcher: '/seller/v1/stock-locations',
      middlewares: [validateAndTransformQuery(SellerListQuery, {})],
    },
  ],
})
