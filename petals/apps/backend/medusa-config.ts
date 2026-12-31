import { loadEnv, defineConfig } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

// Notifications (board #106, ADR-003): one provider per channel, picked by
// config. Email goes over SMTP when SMTP_HOST is set (Mailpit locally, any
// provider's SMTP in production); otherwise it is only logged. WhatsApp and
// SMS go to the dev sender in development and tests until a vendor's provider
// is added; elsewhere an unconfigured channel fails and is recorded as
// failed, it is never silently "sent".
const smtpEmail = process.env.SMTP_HOST && process.env.NODE_ENV !== 'test'
const loggedChannels = ['feed', ...(smtpEmail ? [] : ['email'])]
// WhatsApp and SMS (#92): no vendor yet. In development and tests our dev sender takes them and logs
// only the template and last 4 digits (Medusa's local provider would print the text, which can hold
// a sign-in code). Anywhere else they have no provider until a vendor's is added here, so nothing is
// "sent" into a log: the send fails as not configured.
const devMessages = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test'
const notificationProviders = [
  { resolve: '@medusajs/medusa/notification-local', id: 'local', options: { channels: loggedChannels } },
  ...(devMessages ? [{ resolve: './src/modules/notification-dev-messages', id: 'dev-messages', options: { channels: ['whatsapp', 'sms'] } }] : []),
  ...(smtpEmail
    ? [
        {
          resolve: './src/modules/notification-smtp',
          id: 'smtp',
          options: {
            channels: ['email'],
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT || 587),
            secure: process.env.SMTP_SECURE === 'true',
            user: process.env.SMTP_USER || undefined,
            pass: process.env.SMTP_PASS || undefined,
            from: process.env.NOTIFICATION_FROM_EMAIL,
          },
        },
      ]
    : []),
]

// Valkey (board #191): with REDIS_URL set, events, workflows and locks are
// shared between the API server and the worker (and across instances).
// Without it (and in tests) Medusa's in-memory versions are used.
const redisUrl = process.env.NODE_ENV === 'test' ? undefined : process.env.REDIS_URL
const valkeyModules = redisUrl
  ? [
      { resolve: '@medusajs/medusa/event-bus-redis', options: { redisUrl } },
      { resolve: '@medusajs/medusa/workflow-engine-redis', options: { redis: { redisUrl } } },
      {
        resolve: '@medusajs/medusa/locking',
        options: {
          providers: [
            { resolve: '@medusajs/medusa/locking-redis', id: 'locking-redis', is_default: true, options: { redisUrl } },
          ],
        },
      },
    ]
  : []

// Public media (board #30): every product image is re-encoded to WebP by our
// "media" file provider, then stored in an S3-compatible bucket (MinIO
// locally, Cloudflare R2 later) or on local disk when MEDIA_STORAGE_DRIVER
// isn't "s3" (tests).
const mediaS3 = process.env.MEDIA_STORAGE_DRIVER === 's3' && process.env.NODE_ENV !== 'test'
const fileModule = {
  resolve: '@medusajs/medusa/file',
  options: {
    providers: [
      {
        resolve: './src/modules/file-media',
        id: 'media',
        options: mediaS3
          ? {
              driver: 's3',
              s3: {
                file_url: process.env.MEDIA_STORAGE_PUBLIC_URL,
                access_key_id: process.env.MEDIA_STORAGE_ACCESS_KEY_ID,
                secret_access_key: process.env.MEDIA_STORAGE_SECRET_ACCESS_KEY,
                region: process.env.MEDIA_STORAGE_REGION || 'auto',
                bucket: process.env.MEDIA_STORAGE_BUCKET,
                endpoint: process.env.MEDIA_STORAGE_ENDPOINT,
                additional_client_config: { forcePathStyle: process.env.MEDIA_STORAGE_FORCE_PATH_STYLE === 'true' },
              },
            }
          : { driver: 'local' },
      },
    ],
  },
}

// Admin two-step sign-in (board #37): Medusa's authenticator-app (TOTP)
// factor. The key encrypts each user's TOTP secret; required outside
// development and tests (src/api/admin-mfa.ts blocks admin until it is set).
// Payments (board #41, ADR-003): Razorpay when its keys are set. Use test-mode
// keys (rzp_test_...) everywhere but production. Without keys only Medusa's
// system provider exists (no online payment). Cash on delivery (#89) is its
// own provider, always registered ("pp_cod_cod"); src/lib/cod.ts decides when
// a bag may use it.
const cod = { resolve: './src/modules/payment-cod', id: 'cod' }
const razorpay = process.env.RAZORPAY_KEY_ID
  ? [
      {
        resolve: './src/modules/payment-razorpay',
        id: 'razorpay',
        options: {
          key_id: process.env.RAZORPAY_KEY_ID,
          key_secret: process.env.RAZORPAY_KEY_SECRET,
          webhook_secret: process.env.RAZORPAY_WEBHOOK_SECRET,
        },
      },
    ]
  : []

const isLocal = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test'
const authModule = {
  resolve: '@medusajs/medusa/auth',
  options: {
    mfa: {
      encryption_key: process.env.AUTH_MFA_ENCRYPTION_KEY || (isLocal ? 'local-development-mfa-key-not-for-production' : undefined),
      providers: [{ id: 'totp', options: { issuer: 'Selected by Mike' } }],
    },
    providers: [{ resolve: '@medusajs/medusa/auth-emailpass', id: 'emailpass' }],
  },
}

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    redisUrl,
    // "shared" locally; "server" and "worker" as separate processes when deployed
    workerMode: (process.env.MEDUSA_WORKER_MODE as 'shared' | 'worker' | 'server') || 'shared',
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
      // Ours are stricter and cover every answer: src/lib/http-security.ts (#50).
      securityHeaders: { enabled: false },
    }
  },
  modules: [
    ...valkeyModules,
    fileModule,
    authModule,
    {
      resolve: './src/modules/brand-config',
    },
    {
      resolve: './src/modules/seller',
    },
    // Seller performance: daily numbers, warnings and restrictions, appeals, targets (#129)
    {
      resolve: './src/modules/seller-health',
    },
    {
      resolve: './src/modules/attribute-set',
    },
    {
      resolve: './src/modules/product-approval',
    },
    {
      resolve: './src/modules/policy',
    },
    {
      resolve: './src/modules/commission',
    },
    {
      resolve: './src/modules/payout',
    },
    {
      resolve: './src/modules/compliance',
    },
    {
      resolve: './src/modules/curation',
    },
    {
      resolve: './src/modules/product-brand',
    },
    {
      resolve: './src/modules/stock-batch',
    },
    {
      resolve: './src/modules/help',
    },
    {
      resolve: './src/modules/newsletter',
    },
    {
      resolve: './src/modules/product-request',
    },
    {
      resolve: './src/modules/shopper-auth',
    },
    {
      resolve: './src/modules/wishlist',
    },
    {
      resolve: './src/modules/order-group',
    },
    {
      resolve: './src/modules/payment-check',
    },
    {
      resolve: './src/modules/support',
    },
    {
      resolve: './src/modules/shopper-messages',
    },
    {
      resolve: './src/modules/order-care',
    },
    // Package shipping and tracking (#91): courier, AWB, package status and its event log.
    {
      resolve: './src/modules/package-tracking',
    },
    // GST invoices and credit notes per package, in the seller's name (#90).
    {
      resolve: './src/modules/invoicing',
    },
    // Admin actions, price changes and refunds (#49).
    {
      resolve: './src/modules/audit-log',
    },
    // What shoppers were asked to pay over time: the old price next to a sale price (#280).
    {
      resolve: './src/modules/price-history',
    },
    {
      resolve: '@medusajs/medusa/notification',
      options: { providers: notificationProviders },
    },
    {
      resolve: '@medusajs/medusa/payment',
      // Provider id "pp_razorpay_razorpay"; webhooks at POST /hooks/payment/razorpay_razorpay.
      options: { providers: [...razorpay, cod] },
    },
    {
      resolve: '@medusajs/medusa/fulfillment',
      options: {
        providers: [
          // Medusa's own, kept for the platform location and returns.
          { resolve: '@medusajs/medusa/fulfillment-manual', id: 'manual' },
          // "Standard delivery" priced per seller package (#40, ADR-006): provider id "sbm-delivery_sbm".
          { resolve: './src/modules/delivery-fulfillment', id: 'sbm' },
        ],
      },
    },
    {
      resolve: '@medusajs/medusa/tax',
      options: {
        providers: [
          {
            // Registered as tax provider "tp_gst_india" (see src/modules/gst-tax).
            resolve: './src/modules/gst-tax',
            id: 'india',
            options: {
              origin_state: process.env.GST_ORIGIN_STATE || 'KL',
              prices_include_tax: true,
            },
          },
        ],
      },
    },
  ],
})
