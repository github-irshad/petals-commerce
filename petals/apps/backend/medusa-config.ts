import { loadEnv, defineConfig } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

// Notifications (board #106, ADR-003): one provider per channel, picked by
// config. Email goes over SMTP when SMTP_HOST is set (Mailpit locally, any
// provider's SMTP in production); otherwise it is only logged. WhatsApp and
// SMS are logged until a provider is added; in production an unconfigured
// channel fails and is recorded as failed, it is never silently "sent".
const smtpEmail = process.env.SMTP_HOST && process.env.NODE_ENV !== 'test'
const loggedChannels = [
  'feed',
  ...(smtpEmail ? [] : ['email']),
  ...(process.env.NODE_ENV === 'production' ? [] : ['whatsapp', 'sms']),
]
const notificationProviders = [
  { resolve: '@medusajs/medusa/notification-local', id: 'local', options: { channels: loggedChannels } },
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
    }
  },
  modules: [
    ...valkeyModules,
    {
      resolve: './src/modules/brand-config',
    },
    {
      resolve: './src/modules/seller',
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
      resolve: './src/modules/compliance',
    },
    {
      resolve: '@medusajs/medusa/notification',
      options: { providers: notificationProviders },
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
