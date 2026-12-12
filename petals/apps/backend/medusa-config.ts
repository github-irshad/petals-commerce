import { loadEnv, defineConfig } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
    }
  },
  modules: [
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
