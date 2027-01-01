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
  AdminVerificationQueueQuery,
  AdminRecordSellerCheck,
  AdminSellerDecision,
  AdminSetProductSeller,
} from './admin/v1/sellers/validators'
import {
  SellerAcceptAgreement,
  SellerCreateProduct,
  SellerFeePreview,
  SellerEmailVerify,
  SellerListQuery,
  SellerDispatchSettings,
  SellerNotificationSettings,
  SellerUpdateProduct,
  SellerUpdateVariant,
  SellerGstr1FileQuery,
  SellerGstr1Query,
  SellerReturnDecision,
  SellerReturnsQuery,
} from './seller/v1/validators'
import { AdminCreateFeeVersion, AdminFeeVersionsQuery } from './admin/v1/fee-versions/validators'
import { AdminMoneyRulesQuery, AdminPublishMoneyRules } from './admin/v1/money-rules/validators'
import { CouponMoneySchema } from '../lib/discounts'
import { bagStillOpen, couponsStillFitCollection, refusalChargesOnBag, refusalChargesSeen } from './coupon-guard'
import { AdminCreatePolicyVersion, AdminPoliciesQuery } from './admin/v1/policies/validators'
import { SaveDeclaration } from '../lib/declaration-validator'
import { SaveCuration } from '../lib/curation'
import { UpdateShopCategory } from '../lib/shop-categories'
import { LabReportFields } from '../lib/lab-report'
import { HelpEntryInput, HelpEntryUpdate, HelpInsightsQuery, HelpQuery, HelpSearchQuery } from '../lib/help'
import { NewsletterSignup, NewsletterToken } from '../lib/newsletter'
import { CompleteSignup, SendOtp, VerifyOtp } from '../lib/shopper-otp'
import { DeleteAccount } from '../lib/shopper-account'
import { noShopperTokenRefresh, requireCurrentSession } from '../lib/shopper-session'
import { ChangePhone, ConfirmEmail, EmailCode, PhoneCode, UpdateProfile } from '../lib/shopper-profile'
import { CreateProductRequest, ListProductRequests, UpdateProductRequest } from '../lib/product-request'
import { ListOrphanRefunds } from '../lib/payment-orphans'
import { MessageLogQuery, UpdateMessagePrefs } from '../lib/messages/preferences'
import { AdminAskSeller, AdminReply, AdminSellerAnswer, AdminTicketsQuery, AdminUpdateTicket, CreateGrievance, CreateProblem, EscalateTicket, MyTicketsQuery, ShopperReply } from '../lib/support'
import { ListMyOrders } from '../lib/shopper-orders'
import { orderCareRoutes } from './order-care-routes'
import { shippingRoutes } from './shipping-routes'
import { invoiceRoutes } from './invoice-routes'
import { payoutRoutes } from './payout-routes'
import { ImportProducts } from './seller/v1/products/import/route'
import { SellerOrdersQuery } from '../lib/seller-orders'
import { SellerDeclineOrder } from '../lib/order-care/cancel'
import { PincodeReportQuery } from '../lib/shipping/pincode-rules'
import { SellerBookCourier } from '../lib/shipping/booking'
import { SellerPackOrder, SellerShipOrder } from '../lib/shipping/packing'
import { StoreListingQuery } from '../lib/store-listing'
import { SellerProductsQuery } from '../lib/seller-product-list'
import { SetProductBrand, StoreBrandsQuery } from '../lib/product-brand'
import { AddBatch, UpdateBatch } from '../lib/batch-validators'
import { AdminListingDecision, AdminListingsQuery, AdminSetProductAttributes } from './admin/v1/products/validators'
import { AdminSellerChangeDecision, AdminSellerChangesQuery, SellerBusinessChange, SellerChangePassword, SellerCloseAccount } from '../lib/seller-changes'
import { SELLER_ACTOR } from '../lib/seller-context'
import { SellerPublicDetails } from '../lib/seller-public'
import { AdminAppealDecision, AdminSellerHealthAction, AdminSellerHealthQuery, HealthRulesInput, SellerAppeal } from '../lib/seller-health/rules'
import { assertSafeConfig, startSecurityHeaders } from '../lib/http-security'
import { loginKey, rateLimit, visitorKey } from '../lib/rate-limit'
import { endSessionsAfterReset, humanCheck, noCustomerPasswords, loginStepUp, releaseUnverifiedSellerEmail, sellerAuth, sellerPasswordRule } from './auth-guards'
import { documentUpload, productPhotosUpload, ticketUpload } from './uploads'
import { saleWithinMrp } from './sale-price-guard'
import { requireAdminMfa } from './admin-mfa'
import { auditAdminActions, auditContext } from '../lib/audit/context'
import { AuditEventsQuery } from '../lib/audit/view'
import { codCompletionRules, codSessionsOnlyThroughCheckout, noManualPaymentCompletion, noManualPaymentSession, noShopperCustomerMetadata } from './payment-guard'
import { AdminSellerCod, ChoosePaymentMethod } from '../lib/cod'
import { cartAddresses, changedIndianAddress, hideCartAddressMetadata, newIndianAddress, noReservedMetadata } from './address-guard'
import { AddToWishlist, WishlistQuery } from '../lib/wishlist'
import { DeliveryCheckQuery } from '../lib/delivery'
import { cartLimits, ClaimCart } from '../lib/shopper-cart'
import {
  SellerBankChange,
  SellerBankStep,
  SellerBusinessStep,
  SellerDocumentProfile,
  SellerDocumentUpload,
  SellerPickupChange,
  SellerPickupStep,
  SellerRegister,
} from './seller/v1/onboarding/validators'
import { z } from '@medusajs/framework/zod'

const loginEmail = (req: { body?: unknown }) =>
  String((req.body as { email?: unknown })?.email ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 254)
// Reset-password requests name the account in `identifier`; counted per
// account type too, so an admin and a seller with the same email don't share a count.
const resetIdentifier = (req: { body?: unknown; params?: Record<string, string> }) =>
  `${req.params?.actor_type ?? ''}:${String((req.body as { identifier?: unknown })?.identifier ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 254)}`
// Shopper profile changes go through /store/v1/account/profile (#162).
const noShopperProfileUpdate = (_req: unknown, res: { status: (n: number) => { json: (b: object) => void } }) => {
  res.status(404).json({ type: 'not_found', message: 'Update your profile from your account page.' })
}
const MIN = 60 * 1000
const HOUR = 60 * MIN
// Counts per signed-in shopper (the visitor when there is none).
const customerKey = (req: Parameters<typeof visitorKey>[0]) => {
  const id = (req as { auth_context?: { actor_id?: string } }).auth_context?.actor_id
  return id ? `customer:${id}` : visitorKey(req)
}

// The product index declares filterable `status` and `sales_channel_ids`, so
// the route narrows it to published products in the key's sales channels.
// This file loads whenever the server serves HTTP (#50).
assertSafeConfig()
startSecurityHeaders()

export default defineMiddlewares({
  routes: [
    // Admin two-step sign-in is required (board #37); runs after Medusa's admin auth.
    {
      matcher: '/admin*',
      middlewares: [requireAdminMfa, auditAdminActions, auditContext],
    },
    // Price changes and refunds are logged with who made them (#49).
    {
      matcher: '/seller/v1*',
      middlewares: [auditContext],
    },
    {
      matcher: '/store/v1*',
      middlewares: [auditContext],
    },
    {
      method: ['GET'],
      matcher: '/admin/v1/audit-events',
      middlewares: [validateAndTransformQuery(AuditEventsQuery, {})],
    },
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
    // Parcels sent back by PIN code (board #117)
    {
      method: ['GET'],
      matcher: '/admin/v1/brand-configs/:id/pincodes',
      middlewares: [validateAndTransformQuery(PincodeReportQuery, {})],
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
    // Seller of a product (board #192)
    {
      method: ['POST'],
      matcher: '/admin/v1/products/:id/seller',
      middlewares: [validateAndTransformBody(AdminSetProductSeller)],
    },
    // Product review queue (board #104)
    {
      method: ['GET'],
      matcher: '/admin/v1/listings',
      middlewares: [validateAndTransformQuery(AdminListingsQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/products/:id/listing/decision',
      middlewares: [validateAndTransformBody(AdminListingDecision)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/products/:id/attributes',
      middlewares: [validateAndTransformBody(AdminSetProductAttributes)],
    },
    // Stock by batch (board #110)
    {
      method: ['POST'],
      matcher: '/seller/v1/products/:id/variants/:variantId/batches',
      middlewares: [validateAndTransformBody(AddBatch)],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/products/:id/batches/:batchId',
      middlewares: [validateAndTransformBody(UpdateBatch)],
    },
    // Seller add-product form (board #109)
    {
      method: ['POST'],
      matcher: '/seller/v1/products/:id/attributes',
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
    // Seller verification queue (board #102)
    {
      method: ['GET'],
      matcher: '/admin/v1/seller-verification',
      middlewares: [validateAndTransformQuery(AdminVerificationQueueQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/sellers/:id/verification/checks',
      middlewares: [validateAndTransformBody(AdminRecordSellerCheck)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/sellers/:id/verification/decision',
      middlewares: [validateAndTransformBody(AdminSellerDecision)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/sellers/:id/users',
      middlewares: [validateAndTransformBody(AdminCreateSellerUser)],
    },
    // Auth limits (board #36). Every POST under /auth counts per visitor;
    // the routes below add tighter limits for logins, codes and reset emails.
    {
      method: ['POST'],
      matcher: '/auth*',
      middlewares: [rateLimit({ name: 'auth-any', windowMs: 15 * MIN, max: 100 })],
    },
    // Admin login: per visitor and per visitor + email. No bot check: the
    // stock admin can't show one, and a step-up there would let a stranger
    // lock the team out. Admin also sits behind Cloudflare Access and 2FA (#37).
    {
      method: ['POST'],
      matcher: '/auth/user/emailpass',
      middlewares: [
        rateLimit({ name: 'admin-auth-login', windowMs: 15 * MIN, max: 20 }),
        rateLimit({ name: 'admin-auth-login-email', windowMs: 15 * MIN, max: 10, key: (req) => `${visitorKey(req)}:${loginEmail(req)}` }),
      ],
    },
    {
      // Accepting an admin invite.
      method: ['POST'],
      matcher: '/auth/user/emailpass/register',
      middlewares: [rateLimit({ name: 'admin-auth-register', windowMs: HOUR, max: 10 })],
    },
    {
      method: ['POST'],
      matcher: '/auth/user/emailpass/update',
      middlewares: [rateLimit({ name: 'admin-auth-update', windowMs: HOUR, max: 10 })],
    },
    {
      // Reset-password emails (admin and sellers): per visitor and per address, so nobody's inbox can be flooded.
      method: ['POST'],
      matcher: '/auth/:actor_type/emailpass/reset-password',
      middlewares: [
        rateLimit({ name: 'auth-reset-password', windowMs: HOUR, max: 5 }),
        rateLimit({ name: 'auth-reset-password-account', windowMs: HOUR, max: 3, key: resetIdentifier }),
      ],
    },
    // Two-step login and verification codes. Medusa checks the login first,
    // so these count per login (any IP) as well as per visitor.
    {
      method: ['POST'],
      matcher: '/auth/mfa/challenges/:id/verify',
      middlewares: [
        rateLimit({ name: 'auth-mfa-challenge', windowMs: 15 * MIN, max: 10 }),
        rateLimit({ name: 'auth-mfa-challenge-login', windowMs: 15 * MIN, max: 10, key: loginKey }),
      ],
    },
    {
      method: ['POST'],
      matcher: '/auth/mfa/factors/:id/verify',
      middlewares: [
        rateLimit({ name: 'auth-mfa-factor', windowMs: 15 * MIN, max: 10 }),
        rateLimit({ name: 'auth-mfa-factor-login', windowMs: 15 * MIN, max: 10, key: loginKey }),
      ],
    },
    {
      method: ['POST'],
      matcher: '/auth/verification/request',
      middlewares: [
        rateLimit({ name: 'auth-verification-request', windowMs: HOUR, max: 10 }),
        rateLimit({ name: 'auth-verification-request-login', windowMs: HOUR, max: 10, key: loginKey }),
      ],
    },
    {
      method: ['POST'],
      matcher: '/auth/verification/confirm',
      middlewares: [rateLimit({ name: 'auth-verification-confirm', windowMs: 15 * MIN, max: 10 })],
    },
    // Seller sign-up (board #97). 1) create a login, 2) register the seller.
    {
      method: ['POST'],
      matcher: `/auth/${SELLER_ACTOR}/emailpass/register`,
      middlewares: [
        rateLimit({ name: 'seller-auth-register', windowMs: 60 * 60 * 1000, max: 10 }),
        humanCheck,
        sellerPasswordRule,
        releaseUnverifiedSellerEmail,
      ],
    },
    {
      // Password change after a reset link: same strength rule.
      method: ['POST'],
      matcher: `/auth/${SELLER_ACTOR}/emailpass/update`,
      middlewares: [rateLimit({ name: 'seller-auth-update', windowMs: 60 * 60 * 1000, max: 10 }), sellerPasswordRule, endSessionsAfterReset],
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
          key: (req) => `${visitorKey(req)}:${loginEmail(req)}`,
        }),
        // Per account: failed logins only, then a bot check instead of a block.
        loginStepUp,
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
        ['/seller/v1/onboarding/documents/profile', SellerDocumentProfile],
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
      // Multipart upload: our parser instead of the JSON body parser.
      method: ['POST'],
      matcher: '/seller/v1/onboarding/documents',
      bodyParser: false,
      middlewares: [
        rateLimit({ name: 'seller-document-upload', windowMs: 10 * 60 * 1000, max: 30 }),
        documentUpload,
        validateAndTransformBody(SellerDocumentUpload),
      ],
    },
    {
      method: ['GET'],
      matcher: '/seller/v1/products',
      middlewares: [validateAndTransformQuery(SellerProductsQuery, {})],
    },
    // Seller order queue (board #113)
    {
      method: ['GET'],
      matcher: '/seller/v1/orders',
      middlewares: [validateAndTransformQuery(SellerOrdersQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/orders/:id/accept',
      middlewares: [rateLimit({ name: 'seller-order-accept', windowMs: 60 * 1000, max: 60 })],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/orders/:id/decline',
      middlewares: [rateLimit({ name: 'seller-order-decline', windowMs: 60 * 1000, max: 30 }), validateAndTransformBody(SellerDeclineOrder)],
    },
    // "You get" while a price is typed (board #120)
    {
      method: ['POST'],
      matcher: '/seller/v1/fees/preview',
      middlewares: [rateLimit({ name: 'seller-fee-preview', windowMs: 60 * 1000, max: 120 }), validateAndTransformBody(SellerFeePreview)],
    },
    // Pack and ship (board #115)
    {
      method: ['POST'],
      matcher: '/seller/v1/orders/:id/pack',
      middlewares: [rateLimit({ name: 'seller-order-pack', windowMs: 60 * 1000, max: 60 }), validateAndTransformBody(SellerPackOrder)],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/orders/:id/ship',
      middlewares: [rateLimit({ name: 'seller-order-ship', windowMs: 60 * 1000, max: 60 }), validateAndTransformBody(SellerShipOrder)],
    },
    // The seller chooses and books the courier (EC-309); each call asks an outside service.
    {
      method: ['GET'],
      matcher: '/seller/v1/orders/:id/couriers',
      middlewares: [rateLimit({ name: 'seller-order-couriers', windowMs: 60 * 1000, max: 30 })],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/orders/:id/courier',
      middlewares: [rateLimit({ name: 'seller-order-courier', windowMs: 60 * 1000, max: 20 }), validateAndTransformBody(SellerBookCourier)],
    },
    {
      method: ['GET'],
      matcher: '/seller/v1/orders/:id/documents',
      middlewares: [rateLimit({ name: 'seller-order-documents', windowMs: 60 * 1000, max: 30 })],
    },
    // GSTR-1 sales reports (board #124)
    {
      method: ['GET'],
      matcher: '/seller/v1/reports/gstr1',
      middlewares: [rateLimit({ name: 'seller-gstr1', windowMs: 60 * 1000, max: 30 }), validateAndTransformQuery(SellerGstr1Query, {})],
    },
    {
      method: ['GET'],
      matcher: '/seller/v1/reports/gstr1/file',
      middlewares: [rateLimit({ name: 'seller-gstr1-file', windowMs: 60 * 1000, max: 30 }), validateAndTransformQuery(SellerGstr1FileQuery, {})],
    },
    // Return review (board #127)
    {
      method: ['GET'],
      matcher: '/seller/v1/returns',
      middlewares: [validateAndTransformQuery(SellerReturnsQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/returns/:id/decision',
      middlewares: [rateLimit({ name: 'seller-return-decision', windowMs: 60 * 1000, max: 30 }), validateAndTransformBody(SellerReturnDecision)],
    },
    {
      method: ['GET'],
      matcher: '/seller/v1/returns/:id/photos/:photoId',
      middlewares: [rateLimit({ name: 'seller-return-photo', windowMs: 60 * 1000, max: 120 })],
    },
    // Seller agreement (board #103)
    {
      method: ['POST'],
      matcher: '/seller/v1/agreement/accept',
      middlewares: [
        rateLimit({ name: 'seller-agreement-accept', windowMs: 10 * 60 * 1000, max: 20 }),
        validateAndTransformBody(SellerAcceptAgreement),
      ],
    },
    // Policy versions (board #103)
    {
      method: ['GET'],
      matcher: '/admin/v1/policies',
      middlewares: [validateAndTransformQuery(AdminPoliciesQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/policies',
      middlewares: [validateAndTransformBody(AdminCreatePolicyVersion)],
    },
    // Seller fees (board #119)
    {
      method: ['GET'],
      matcher: '/admin/v1/fee-versions',
      middlewares: [validateAndTransformQuery(AdminFeeVersionsQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/fee-versions',
      middlewares: [validateAndTransformBody(AdminCreateFeeVersion)],
    },
    // Money rules and who pays for a coupon (board #266)
    {
      method: ['GET'],
      matcher: '/admin/v1/money-rules',
      middlewares: [validateAndTransformQuery(AdminMoneyRulesQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/money-rules',
      middlewares: [validateAndTransformBody(AdminPublishMoneyRules)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/promotions/:id/money',
      middlewares: [validateAndTransformBody(CouponMoneySchema)],
    },
    // Email confirmation by code (board #201)
    {
      method: ['POST'],
      matcher: '/seller/v1/email/send-code',
      middlewares: [rateLimit({ name: 'seller-email-send-code', windowMs: 60 * 60 * 1000, max: 20 })],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/email/verify',
      middlewares: [
        rateLimit({ name: 'seller-email-verify', windowMs: 15 * 60 * 1000, max: 30 }),
        validateAndTransformBody(SellerEmailVerify),
      ],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/settings/notifications',
      middlewares: [validateAndTransformBody(SellerNotificationSettings)],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/settings/dispatch',
      middlewares: [validateAndTransformBody(SellerDispatchSettings)],
    },
    // Bank, business, pickup, password and closing (#131). The ones that ask for
    // the password share one count per login, so it can't be guessed across them.
    ...(
      [
        ['/seller/v1/settings/bank', SellerBankChange],
        ['/seller/v1/settings/pickup-address', SellerPickupChange],
        ['/seller/v1/settings/password', SellerChangePassword],
        ['/seller/v1/settings/close', SellerCloseAccount],
      ] as const
    ).map(([matcher, schema]) => ({
      method: ['POST' as const],
      matcher,
      middlewares: [rateLimit({ name: 'seller-password-check', windowMs: 15 * 60 * 1000, max: 10, key: loginKey }), validateAndTransformBody(schema)],
    })),
    {
      method: ['POST'],
      matcher: '/seller/v1/settings/business',
      middlewares: [rateLimit({ name: 'seller-settings-change', windowMs: 60 * 60 * 1000, max: 30 }), validateAndTransformBody(SellerBusinessChange)],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/settings/public-details',
      middlewares: [rateLimit({ name: 'seller-settings-change', windowMs: 60 * 60 * 1000, max: 30 }), validateAndTransformBody(SellerPublicDetails)],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/settings/changes/:id/cancel',
      middlewares: [rateLimit({ name: 'seller-settings-change', windowMs: 60 * 60 * 1000, max: 30 })],
    },
    // Seller performance (#129)
    {
      method: ['POST'],
      matcher: '/seller/v1/performance/appeal',
      middlewares: [rateLimit({ name: 'seller-appeal', windowMs: 60 * 60 * 1000, max: 20 }), validateAndTransformBody(SellerAppeal)],
    },
    { method: ['GET'], matcher: '/admin/v1/seller-health', middlewares: [validateAndTransformQuery(AdminSellerHealthQuery, {})] },
    { method: ['POST'], matcher: '/admin/v1/seller-health/appeals/:id', middlewares: [validateAndTransformBody(AdminAppealDecision)] },
    { method: ['POST'], matcher: '/admin/v1/sellers/:id/health/actions', middlewares: [validateAndTransformBody(AdminSellerHealthAction)] },
    { method: ['POST'], matcher: '/admin/v1/seller-standards', middlewares: [validateAndTransformBody(HealthRulesInput)] },
    { method: ['GET'], matcher: '/admin/v1/seller-changes', middlewares: [validateAndTransformQuery(AdminSellerChangesQuery, {})] },
    { method: ['POST'], matcher: '/admin/v1/seller-changes/:id/decision', middlewares: [validateAndTransformBody(AdminSellerChangeDecision)] },
    // Sales (price lists) never above MRP (board #31)
    { method: ['POST'], matcher: '/admin/price-lists', middlewares: [saleWithinMrp] },
    { method: ['POST'], matcher: '/admin/price-lists/:id/prices/batch', middlewares: [saleWithinMrp] },
    // Product photos (board #30)
    {
      method: ['POST'],
      matcher: '/seller/v1/products/:id/images',
      bodyParser: false,
      middlewares: [rateLimit({ name: 'seller-product-photos', windowMs: 10 * 60 * 1000, max: 60 }), productPhotosUpload],
    },
    // Product brand (board #204)
    {
      method: ['POST'],
      matcher: '/seller/v1/products/:id/brand',
      // Each new name creates a brand row; keep it bounded per visitor.
      middlewares: [rateLimit({ name: 'seller-product-brand', windowMs: 60 * 60 * 1000, max: 120 }), validateAndTransformBody(SetProductBrand)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/products/:id/brand',
      middlewares: [validateAndTransformBody(SetProductBrand)],
    },
    {
      method: ['GET'],
      matcher: '/store/v1/brands',
      middlewares: [rateLimit({ name: 'store-brands', windowMs: 60 * 1000, max: 120 }), validateAndTransformQuery(StoreBrandsQuery, {})],
    },
    // Category menus: only categories with products, minus the ones admin hid (board #295)
    {
      method: ['GET'],
      matcher: '/store/v1/shop-categories',
      middlewares: [rateLimit({ name: 'store-shop-categories', windowMs: 60 * 1000, max: 120 })],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/shop-categories/:id',
      middlewares: [validateAndTransformBody(UpdateShopCategory)],
    },
    // Shop listing and search (board #32)
    {
      method: ['GET'],
      matcher: '/store/v1/products',
      middlewares: [rateLimit({ name: 'store-product-listing', windowMs: 60 * 1000, max: 120 }), validateAndTransformQuery(StoreListingQuery, {})],
    },
    // Pincode check on the product page (board #87)
    {
      method: ['GET'],
      matcher: '/store/v1/products/:id/delivery',
      middlewares: [rateLimit({ name: 'store-delivery-check', windowMs: 60 * 1000, max: 30 }), validateAndTransformQuery(DeliveryCheckQuery, {})],
    },
    // Lab reports for skin and hair care (board #85)
    {
      method: ['POST'],
      matcher: '/seller/v1/products/:id/lab-report',
      bodyParser: false,
      middlewares: [rateLimit({ name: 'seller-lab-report', windowMs: 60 * 60 * 1000, max: 60 }), documentUpload, validateAndTransformBody(LabReportFields)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/products/:id/lab-report',
      bodyParser: false,
      middlewares: [documentUpload, validateAndTransformBody(LabReportFields)],
    },
    {
      method: ['GET'],
      matcher: '/store/v1/products/:id/lab-report/file',
      middlewares: [rateLimit({ name: 'store-lab-report-file', windowMs: 60 * 1000, max: 30 })],
    },
    // Curation (board #84)
    {
      method: ['POST'],
      matcher: '/admin/v1/products/:id/curation',
      middlewares: [validateAndTransformBody(SaveCuration)],
    },
    // Legal Metrology declarations (board #29)
    {
      method: ['POST'],
      matcher: '/seller/v1/products/:id/declaration',
      middlewares: [validateAndTransformBody(SaveDeclaration)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/products/:id/declaration',
      middlewares: [validateAndTransformBody(SaveDeclaration)],
    },
    // Seller product create and edit (board #28)
    // Shoppers have no passwords (board #33): close Medusa's customer emailpass routes
    {
      matcher: '/auth/customer/emailpass*',
      middlewares: [noCustomerPasswords],
    },
    // Shopper sign-in with mobile + one-time code (board #33): Turnstile on send, limits per visitor
    // per hour and per day (#36); per-number and all-numbers caps are in lib/otp/limits. One mobile
    // network or office can put many shoppers behind one address, hence 60 and 300 (decided 27 Dec 2026).
    {
      method: ['POST'],
      matcher: '/store/v1/auth/otp/send',
      middlewares: [
        rateLimit({ name: 'store-otp-send', windowMs: HOUR, max: 60 }),
        rateLimit({ name: 'store-otp-send-day', windowMs: 24 * HOUR, max: 300 }),
        humanCheck,
        validateAndTransformBody(SendOtp),
      ],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/auth/otp/verify',
      middlewares: [rateLimit({ name: 'store-otp-verify', windowMs: 15 * 60 * 1000, max: 20 }), validateAndTransformBody(VerifyOtp)],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/auth/otp/signup',
      middlewares: [rateLimit({ name: 'store-otp-signup', windowMs: HOUR, max: 60 }), validateAndTransformBody(CompleteSignup)],
    },
    // Download my data and delete my account (board #39): signed-in shopper, own account only
    {
      matcher: '/store/v1/account*',
      middlewares: [authenticate('customer', ['session', 'bearer']), requireCurrentSession],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/account/sessions/end-others',
      middlewares: [rateLimit({ name: 'store-account-end-sessions', windowMs: HOUR, max: 10 })],
    },
    // Sign one device out (#206)
    {
      method: ['POST'],
      matcher: '/store/v1/account/sessions/:id/end',
      middlewares: [rateLimit({ name: 'store-account-end-session', windowMs: HOUR, max: 60, key: customerKey })],
    },
    // Profile and change number (#162). Medusa's own profile update is closed: it would let a
    // shopper set their phone without a code or overwrite their consent records.
    {
      method: ['POST'],
      matcher: '/store/customers/me',
      middlewares: [noShopperProfileUpdate],
    },
    // Customer metadata holds admin-only flags (e.g. cod_blocked, #89): never set by shoppers.
    {
      method: ['POST'],
      matcher: '/store/customers',
      middlewares: [noShopperCustomerMetadata],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/account/profile',
      middlewares: [rateLimit({ name: 'store-account-profile', windowMs: HOUR, max: 30 }), validateAndTransformBody(UpdateProfile)],
    },
    // Message preferences (#92): the signed-in shopper's own only (auth from /store/v1/account*)
    {
      method: ['POST'],
      matcher: '/store/v1/account/messages',
      middlewares: [rateLimit({ name: 'store-account-messages', windowMs: HOUR, max: 30, key: customerKey }), validateAndTransformBody(UpdateMessagePrefs)],
    },
    // A shopper's sent messages, for support (#92)
    {
      method: ['GET'],
      matcher: '/admin/v1/customers/:id/messages',
      middlewares: [validateAndTransformQuery(MessageLogQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/account/phone/current-code',
      middlewares: [rateLimit({ name: 'store-account-phone-current-code', windowMs: HOUR, max: 5 })],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/account/phone/code',
      middlewares: [rateLimit({ name: 'store-account-phone-code', windowMs: HOUR, max: 5 }), validateAndTransformBody(PhoneCode)],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/account/phone',
      middlewares: [rateLimit({ name: 'store-account-phone', windowMs: 15 * MIN, max: 10 }), validateAndTransformBody(ChangePhone)],
    },
    // Email verification (#34)
    {
      method: ['POST'],
      matcher: '/store/v1/account/email/code',
      middlewares: [rateLimit({ name: 'store-account-email-code', windowMs: HOUR, max: 10 }), validateAndTransformBody(EmailCode)],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/account/email',
      middlewares: [rateLimit({ name: 'store-account-email', windowMs: 15 * MIN, max: 20 }), validateAndTransformBody(ConfirmEmail)],
    },
    // Wishlist (#86): signed-in shopper, own items only.
    {
      matcher: '/store/v1/wishlist*',
      middlewares: [authenticate('customer', ['session', 'bearer']), requireCurrentSession, rateLimit({ name: 'store-wishlist', windowMs: MIN, max: 120 })],
    },
    {
      method: ['GET'],
      matcher: '/store/v1/wishlist',
      middlewares: [validateAndTransformQuery(WishlistQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/wishlist',
      middlewares: [validateAndTransformBody(AddToWishlist)],
    },
    // Bags (#79): the account bag on every device, guest bag merged at sign-in, and bag limits.
    // Bag and checkout limits count per signed-in shopper, not per IP: Indian mobile networks put many
    // shoppers behind one address, and one checkout asks for delivery about 20 times.
    {
      method: ['POST'],
      matcher: '/store/v1/carts/mine',
      middlewares: [authenticate('customer', ['session', 'bearer']), requireCurrentSession, rateLimit({ name: 'store-cart-mine', windowMs: MIN, max: 30, key: loginKey }), validateAndTransformBody(ClaimCart)],
    },
    {
      method: ['POST'],
      matcher: '/store/carts',
      middlewares: [cartLimits, cartAddresses, noReservedMetadata],
    },
    // No unpaid orders outside development and tests (#176); cash on delivery only through the payment step (#89)
    {
      method: ['POST'],
      matcher: '/store/payment-collections/:id/payment-sessions',
      middlewares: [noManualPaymentSession, bagStillOpen, codSessionsOnlyThroughCheckout, refusalChargesSeen, couponsStillFitCollection],
    },
    {
      method: ['POST'],
      matcher: '/store/carts/:id/complete',
      middlewares: [noManualPaymentCompletion, codCompletionRules],
    },
    // The courier cost of an earlier refused order goes on the bag before the payment step (#271)
    {
      method: ['POST'],
      matcher: '/store/carts/:id/shipping-methods',
      middlewares: [refusalChargesOnBag],
    },
    // Cash on delivery (#89): the signed-in owner's own bag
    {
      method: ['GET'],
      matcher: '/store/v1/carts/:id/cod',
      middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-cart-cod', windowMs: MIN, max: 60, key: loginKey })],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/carts/:id/payment-method',
      middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-cart-payment-method', windowMs: MIN, max: 30, key: loginKey }), validateAndTransformBody(ChoosePaymentMethod)],
    },
    // Admin: cash on delivery for all of one seller's products (#89)
    {
      method: ['POST'],
      matcher: '/admin/v1/sellers/:id/cod',
      middlewares: [validateAndTransformBody(AdminSellerCod)],
    },
    // Cart responses never carry address metadata (the GSTIN is owner-only, #175)
    {
      matcher: '/store/carts*',
      middlewares: [hideCartAddressMetadata],
    },
    {
      matcher: '/store/orders*',
      middlewares: [hideCartAddressMetadata],
    },
    // Bag addresses are Indian; a GSTIN is the only extra on billing (#174)
    {
      method: ['POST'],
      matcher: '/store/carts/:id',
      middlewares: [rateLimit({ name: 'store-cart-update', windowMs: MIN, max: 60 }), cartAddresses, noReservedMetadata],
    },
    {
      method: ['POST'],
      matcher: '/store/carts/:id/line-items',
      middlewares: [rateLimit({ name: 'store-cart-add', windowMs: MIN, max: 60 }), cartLimits, noReservedMetadata],
    },
    {
      method: ['POST'],
      matcher: '/store/carts/:id/line-items/:line_id',
      middlewares: [cartLimits, noReservedMetadata],
    },
    // The bag's delivery per seller package (#40, #88)
    {
      method: ['GET'],
      matcher: '/store/v1/carts/:id/delivery',
      middlewares: [authenticate('customer', ['session', 'bearer'], { allowUnauthenticated: true }), rateLimit({ name: 'store-cart-delivery', windowMs: MIN, max: 60, key: loginKey })],
    },
    // The "Order placed" page (#177): the signed-in owner only
    // The shopper's own orders (#181): one per checkout, package by package
    {
      method: ['GET'],
      matcher: '/store/v1/orders',
      middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-my-orders', windowMs: MIN, max: 60 }), validateAndTransformQuery(ListMyOrders, {})],
    },
    // One order for its owner (#182); someone else's is a 404
    {
      method: ['GET'],
      matcher: '/store/v1/orders/:id',
      middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-my-order', windowMs: MIN, max: 60 })],
    },
    {
      method: ['GET'],
      matcher: '/store/v1/orders/:id/confirmation',
      middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-order-confirmation', windowMs: MIN, max: 60 })],
    },
    // The GSTIN on the bag's billing address (#175): the signed-in owner only
    {
      method: ['GET'],
      matcher: '/store/v1/carts/:id/billing',
      middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-cart-billing', windowMs: MIN, max: 60, key: loginKey })],
    },
    // Saved addresses (#164): Indian addresses only, capped per account.
    {
      method: ['POST'],
      matcher: '/store/customers/me/addresses',
      middlewares: [rateLimit({ name: 'store-addresses', windowMs: HOUR, max: 60 }), newIndianAddress],
    },
    {
      method: ['POST'],
      matcher: '/store/customers/me/addresses/:address_id',
      middlewares: [rateLimit({ name: 'store-addresses', windowMs: HOUR, max: 60 }), changedIndianAddress],
    },
    // Ended sessions (#166): any store request or token refresh with an older shopper token is refused, and refresh with an older seller one (#131).
    {
      matcher: '/store*',
      middlewares: [requireCurrentSession],
    },
    {
      method: ['POST'],
      matcher: '/auth/token/refresh',
      middlewares: [requireCurrentSession, noShopperTokenRefresh],
    },
    {
      method: ['GET'],
      matcher: '/store/v1/account/data',
      middlewares: [rateLimit({ name: 'store-account-data', windowMs: HOUR, max: 5, key: (req) => `customer:${(req as { auth_context?: { actor_id?: string } }).auth_context?.actor_id ?? visitorKey(req)}` })],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/account/delete/code',
      middlewares: [rateLimit({ name: 'store-account-delete-code', windowMs: HOUR, max: 5 })],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/account/delete',
      middlewares: [rateLimit({ name: 'store-account-delete', windowMs: 15 * MIN, max: 10 }), validateAndTransformBody(DeleteAccount)],
    },
    // Weekly picks newsletter (board #94): double opt-in, Turnstile, rate limits
    {
      method: ['POST'],
      matcher: '/store/v1/newsletter',
      middlewares: [rateLimit({ name: 'store-newsletter', windowMs: 60 * 60 * 1000, max: 10 }), humanCheck, validateAndTransformBody(NewsletterSignup)],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/newsletter/confirm',
      middlewares: [rateLimit({ name: 'store-newsletter-token', windowMs: 60 * 60 * 1000, max: 30 }), validateAndTransformBody(NewsletterToken)],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/newsletter/unsubscribe',
      middlewares: [rateLimit({ name: 'store-newsletter-token', windowMs: 60 * 60 * 1000, max: 30 }), validateAndTransformBody(NewsletterToken)],
    },
    // Request a product (board #95)
    {
      method: ['POST'],
      matcher: '/store/v1/product-requests',
      middlewares: [rateLimit({ name: 'store-product-request', windowMs: 60 * 60 * 1000, max: 10 }), humanCheck, validateAndTransformBody(CreateProductRequest)],
    },
    {
      method: ['GET'],
      matcher: '/admin/v1/product-requests',
      middlewares: [validateAndTransformQuery(ListProductRequests, {})],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/product-requests/:id',
      middlewares: [validateAndTransformBody(UpdateProductRequest)],
    },
    // Grievance form (#47): anyone; Turnstile; per visitor and per email address (the
    // acknowledgement goes to the email given, so it can't be used to flood someone).
    {
      method: ['POST'],
      matcher: '/store/v1/grievances',
      middlewares: [
        authenticate('customer', ['session', 'bearer'], { allowUnauthenticated: true }),
        rateLimit({ name: 'store-grievance', windowMs: HOUR, max: 5 }),
        rateLimit({ name: 'store-grievance-email', windowMs: 24 * HOUR, max: 3, key: (req) => `email:${loginEmail(req)}` }),
        humanCheck,
        validateAndTransformBody(CreateGrievance),
      ],
    },
    // Report a problem (#185): signed-in shoppers only, per account, up to 3 photos.
    {
      method: ['POST'],
      matcher: '/store/v1/tickets',
      bodyParser: false,
      middlewares: [
        authenticate('customer', ['session', 'bearer']),
        rateLimit({ name: 'store-ticket', windowMs: HOUR, max: 10, key: (req) => `customer:${(req as { auth_context?: { actor_id?: string } }).auth_context?.actor_id ?? visitorKey(req)}` }),
        humanCheck,
        ticketUpload,
        validateAndTransformBody(CreateProblem),
      ],
    },
    // My tickets (#186): the signed-in shopper's own tickets only, per-account limits.
    {
      method: ['GET'],
      matcher: '/store/v1/tickets',
      middlewares: [authenticate('customer', ['session', 'bearer']), rateLimit({ name: 'store-my-tickets', windowMs: MIN, max: 60 }), validateAndTransformQuery(MyTicketsQuery, {})],
    },
    {
      matcher: '/store/v1/tickets/*',
      middlewares: [authenticate('customer', ['session', 'bearer'])],
    },
    {
      method: ['GET'],
      matcher: '/store/v1/tickets/:id',
      middlewares: [rateLimit({ name: 'store-my-ticket', windowMs: MIN, max: 60 })],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/tickets/:id/messages',
      bodyParser: false,
      middlewares: [rateLimit({ name: 'store-ticket-reply', windowMs: HOUR, max: 30, key: customerKey }), ticketUpload, validateAndTransformBody(ShopperReply)],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/tickets/:id/solve',
      middlewares: [rateLimit({ name: 'store-ticket-move', windowMs: HOUR, max: 30, key: customerKey })],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/tickets/:id/reopen',
      middlewares: [rateLimit({ name: 'store-ticket-move', windowMs: HOUR, max: 30, key: customerKey })],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/tickets/:id/escalate',
      middlewares: [rateLimit({ name: 'store-ticket-escalate', windowMs: 24 * HOUR, max: 5, key: customerKey }), validateAndTransformBody(EscalateTicket)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/tickets/:id/messages',
      middlewares: [validateAndTransformBody(AdminReply)],
    },
    // Bring the seller in (#93)
    {
      method: ['POST'],
      matcher: '/admin/v1/tickets/:id/seller',
      middlewares: [validateAndTransformBody(AdminAskSeller)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/tickets/:id/seller/answer',
      middlewares: [validateAndTransformBody(AdminSellerAnswer)],
    },
    // Support tickets in admin (#47, #185)
    {
      method: ['GET'],
      matcher: '/admin/v1/tickets',
      middlewares: [validateAndTransformQuery(AdminTicketsQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/tickets/:id',
      middlewares: [validateAndTransformBody(AdminUpdateTicket)],
    },
    // Payments refunded because they had no order (board #208)
    {
      method: ['GET'],
      matcher: '/admin/v1/payment-checks/refunds',
      middlewares: [validateAndTransformQuery(ListOrphanRefunds, {})],
    },
    // Help tips and FAQs (board #112)
    {
      method: ['GET'],
      matcher: '/seller/v1/help',
      middlewares: [validateAndTransformQuery(HelpQuery, {})],
    },
    {
      method: ['GET'],
      matcher: '/seller/v1/help/search',
      middlewares: [rateLimit({ name: 'seller-help-search', windowMs: 60 * 1000, max: 30 }), validateAndTransformQuery(HelpSearchQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/help/faqs/:id/opened',
      middlewares: [rateLimit({ name: 'seller-help-opened', windowMs: 60 * 1000, max: 60 })],
    },
    {
      method: ['GET'],
      matcher: '/admin/v1/help/insights',
      middlewares: [validateAndTransformQuery(HelpInsightsQuery, {})],
    },
    // Shop help centre (#184): public, rate-limited
    {
      method: ['GET'],
      matcher: '/store/v1/help',
      middlewares: [rateLimit({ name: 'store-help', windowMs: MIN, max: 120 }), validateAndTransformQuery(HelpQuery, {})],
    },
    {
      method: ['GET'],
      matcher: '/store/v1/help/search',
      middlewares: [rateLimit({ name: 'store-help-search', windowMs: MIN, max: 30 }), validateAndTransformQuery(HelpSearchQuery, {})],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/help',
      middlewares: [validateAndTransformBody(HelpEntryInput)],
    },
    {
      method: ['POST'],
      matcher: '/admin/v1/help/:id',
      middlewares: [validateAndTransformBody(HelpEntryUpdate)],
    },
    // Bulk upload (board #111): a 1 MB CSV inside JSON
    {
      method: ['POST'],
      matcher: '/seller/v1/products/import',
      bodyParser: { sizeLimit: '1.5mb' },
      middlewares: [
        // Per signed-in seller user (falls back to IP), so changing networks doesn't reset it.
        rateLimit({
          name: 'seller-product-import',
          windowMs: 60 * 60 * 1000,
          max: 20,
          key: (req) => {
            const actor = (req as { auth_context?: { actor_id?: string } }).auth_context?.actor_id
            return actor ? `seller:${actor}` : visitorKey(req)
          },
        }),
        validateAndTransformBody(ImportProducts),
      ],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/products',
      middlewares: [rateLimit({ name: 'seller-product-create', windowMs: 60 * 60 * 1000, max: 200 }), validateAndTransformBody(SellerCreateProduct)],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/products/:id',
      middlewares: [validateAndTransformBody(SellerUpdateProduct)],
    },
    {
      method: ['POST'],
      matcher: '/seller/v1/products/:id/variants/:variantId',
      middlewares: [validateAndTransformBody(SellerUpdateVariant)],
    },
    {
      method: ['GET'],
      matcher: '/seller/v1/stock-locations',
      middlewares: [validateAndTransformQuery(SellerListQuery, {})],
    },
    // Package cancellations and refunds (#44), returns (#45)
    ...orderCareRoutes,
    // Package shipping and tracking (#91)
    ...shippingRoutes,
    // GST invoices per package (#90)
    ...invoiceRoutes,
    // Payout ledger (#121)
    ...payoutRoutes,
  ],
})
