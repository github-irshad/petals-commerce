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
import { rateLimit } from '../lib/rate-limit'
import { humanCheck, sellerAuth, sellerPasswordRule } from './auth-guards'
import {
  SellerBankStep,
  SellerBusinessStep,
  SellerPickupStep,
  SellerRegister,
} from './seller/v1/onboarding/validators'
import { z } from '@medusajs/framework/zod'

const loginEmail = (req: { body?: unknown }) =>
  String((req.body as { email?: unknown })?.email ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 254)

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
    // Seller sign-up (board #97). 1) create a login, 2) register the seller.
    {
      method: ['POST'],
      matcher: `/auth/${SELLER_ACTOR}/emailpass/register`,
      middlewares: [
        rateLimit({ name: 'seller-auth-register', windowMs: 60 * 60 * 1000, max: 10 }),
        humanCheck,
        sellerPasswordRule,
      ],
    },
    {
      // Password change after a reset link: same strength rule.
      method: ['POST'],
      matcher: `/auth/${SELLER_ACTOR}/emailpass/update`,
      middlewares: [rateLimit({ name: 'seller-auth-update', windowMs: 60 * 60 * 1000, max: 10 }), sellerPasswordRule],
    },
    {
      method: ['POST'],
      matcher: `/auth/${SELLER_ACTOR}/emailpass`,
      middlewares: [
        rateLimit({ name: 'seller-auth-login', windowMs: 15 * 60 * 1000, max: 20 }),
        rateLimit({
          name: 'seller-auth-login-email',
          windowMs: 15 * 60 * 1000,
          max: 10,
          // IP + email: slows one source guessing one account.
          key: (req) => `${req.ip ?? 'unknown'}:${loginEmail(req)}`,
        }),
        rateLimit({
          // Email only, higher cap: stops guessing spread over many IPs while
          // keeping deliberate lockouts of a seller hard. Proper per-account
          // failure counting with a step-up check comes with #36.
          name: 'seller-auth-login-account',
          windowMs: 60 * 60 * 1000,
          max: 50,
          key: (req) => loginEmail(req),
        }),
      ],
    },
    // Seller Centre API: deny by default. Every /seller/v1 route needs a
    // registered seller user; the only exception is /seller/v1/register,
    // which accepts a new login that has no seller yet.
    {
      matcher: '/seller/v1*',
      middlewares: [sellerAuth],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/register',
      middlewares: [
        rateLimit({ name: 'seller-register', windowMs: 60 * 60 * 1000, max: 10 }),
        validateAndTransformBody(SellerRegister),
      ],
    },
    ...(
      [
        ['/seller/v1/onboarding/business', SellerBusinessStep],
        ['/seller/v1/onboarding/pickup-address', SellerPickupStep],
        ['/seller/v1/onboarding/bank', SellerBankStep],
      ] as const
    ).map(([matcher, schema]) => ({
      method: ['POST'] as ['POST'],
      matcher,
      middlewares: [
        rateLimit({ name: `seller-onboarding:${matcher}`, windowMs: 10 * 60 * 1000, max: 60 }),
        validateAndTransformBody(schema),
      ],
    })),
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
