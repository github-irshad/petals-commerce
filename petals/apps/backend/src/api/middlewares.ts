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
  SellerEmailVerify,
  SellerListQuery,
  SellerNotificationSettings,
  SellerUpdateProduct,
  SellerUpdateVariant,
} from './seller/v1/validators'
import { AdminCreatePolicyVersion, AdminPoliciesQuery } from './admin/v1/policies/validators'
import { SaveDeclaration } from '../lib/declaration-validator'
import { SaveCuration } from '../lib/curation'
import { LabReportFields } from '../lib/lab-report'
import { HelpEntryInput, HelpEntryUpdate, HelpQuery, HelpSearchQuery } from '../lib/help'
import { NewsletterSignup, NewsletterToken } from '../lib/newsletter'
import { CompleteSignup, SendOtp, VerifyOtp } from '../lib/shopper-otp'
import { CreateProductRequest, ListProductRequests, UpdateProductRequest } from '../lib/product-request'
import { ImportProducts } from './seller/v1/products/import/route'
import { StoreListingQuery } from '../lib/store-listing'
import { SellerProductsQuery } from '../lib/seller-product-list'
import { SetProductBrand, StoreBrandsQuery } from '../lib/product-brand'
import { AddBatch, UpdateBatch } from '../lib/batch-validators'
import { AdminListingDecision, AdminListingsQuery, AdminSetProductAttributes } from './admin/v1/products/validators'
import { SELLER_ACTOR } from '../lib/seller-context'
import { clientIp, rateLimit } from '../lib/rate-limit'
import { humanCheck, noCustomerPasswords, loginStepUp, releaseUnverifiedSellerEmail, sellerAuth, sellerPasswordRule } from './auth-guards'
import { documentUpload, productPhotosUpload } from './uploads'
import { saleWithinMrp } from './sale-price-guard'
import {
  SellerBankStep,
  SellerBusinessStep,
  SellerDocumentProfile,
  SellerDocumentUpload,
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
          key: (req) => `${clientIp(req)}:${loginEmail(req)}`,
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
    // Shop listing and search (board #32)
    {
      method: ['GET'],
      matcher: '/store/v1/products',
      middlewares: [rateLimit({ name: 'store-product-listing', windowMs: 60 * 1000, max: 120 }), validateAndTransformQuery(StoreListingQuery, {})],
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
    {
      method: ['POST'],
      matcher: '/store/v1/auth/otp/send',
      middlewares: [rateLimit({ name: 'store-otp-send', windowMs: 60 * 60 * 1000, max: 10 }), humanCheck, validateAndTransformBody(SendOtp)],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/auth/otp/verify',
      middlewares: [rateLimit({ name: 'store-otp-verify', windowMs: 15 * 60 * 1000, max: 20 }), validateAndTransformBody(VerifyOtp)],
    },
    {
      method: ['POST'],
      matcher: '/store/v1/auth/otp/signup',
      middlewares: [rateLimit({ name: 'store-otp-signup', windowMs: 60 * 60 * 1000, max: 10 }), validateAndTransformBody(CompleteSignup)],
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
            return actor ? `seller:${actor}` : clientIp(req)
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
  ],
})
