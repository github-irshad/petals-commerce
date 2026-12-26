const checkEnvVariables = require("./check-env-variables")
const { commonHeaders, shopCsp } = require("./src/lib/security/headers")

checkEnvVariables()

/**
 * Medusa Cloud-related environment variables
 */
const S3_HOSTNAME = process.env.MEDUSA_CLOUD_S3_HOSTNAME
const S3_PATHNAME = process.env.MEDUSA_CLOUD_S3_PATHNAME

/**
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Link", value: '</.well-known/ucp>; rel="ucp"' },
          ...commonHeaders,
          // Staging and previews (#59): keep the whole site out of search. Read when the site is built.
          ...(process.env.SEARCH_INDEXING === "off" ? [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] : []),
        ],
      },
      {
        // Seller Centre gets a stricter one per request in src/middleware.ts (#50).
        source: "/:path((?![a-zA-Z]{2}/seller(?:/|$)).*)",
        headers: [{ key: "Content-Security-Policy", value: shopCsp }],
      },
      {
        source: "/:countryCode/products/:handle",
        headers: [{ key: "Vary", value: "Accept" }],
      },
    ]
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/:countryCode/products/:handle([^/.]+).md",
          destination: "/:countryCode/products/:handle/markdown",
        },
        {
          source: "/:countryCode/products/:handle([^/.]+)",
          has: [{ type: "header", key: "accept", value: ".*text/markdown.*" }],
          destination: "/:countryCode/products/:handle/markdown",
        },
      ],
    }
  },
  logging: {
    fetches: {
      fullUrl: true,
    },
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "http",
        hostname: "localhost",
      },
      // Local MinIO (product photos, #30); never in production builds
      ...(process.env.NODE_ENV !== "production" ? [{ protocol: "http", hostname: "127.0.0.1" }] : []),
      // The public media bucket in each environment, e.g. https://media.selectedbymike.in
      ...(process.env.NEXT_PUBLIC_MEDIA_HOSTNAME
        ? [{ protocol: "https", hostname: process.env.NEXT_PUBLIC_MEDIA_HOSTNAME }]
        : []),
      {
        protocol: "https",
        hostname: "*.s3.*.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "*.s3.amazonaws.com",
      },
      ...(S3_HOSTNAME && S3_PATHNAME
        ? [
            {
              protocol: "https",
              hostname: S3_HOSTNAME,
              pathname: S3_PATHNAME,
            },
          ]
        : []),
    ],
  },
}

module.exports = nextConfig
