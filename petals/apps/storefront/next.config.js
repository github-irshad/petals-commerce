const checkEnvVariables = require("./check-env-variables")
const { join } = require("path")
const { commonHeaders, shopCsp } = require("./src/lib/security/headers")

checkEnvVariables()

/**
 * Medusa Cloud-related environment variables
 */
const S3_HOSTNAME = process.env.MEDUSA_CLOUD_S3_HOSTNAME
const S3_PATHNAME = process.env.MEDUSA_CLOUD_S3_PATHNAME

const isProduction = process.env.NODE_ENV === "production"
// Photos from MinIO on this computer: always in development; for a production build only when asked (browser tests).
const localPhotos = !isProduction || process.env.ALLOW_LOCAL_PHOTOS === "true"
if (!localPhotos && !process.env.NEXT_PUBLIC_MEDIA_HOSTNAME && !S3_HOSTNAME) {
  console.warn("NEXT_PUBLIC_MEDIA_HOSTNAME is not set: product photos will not load.")
}

/**
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The shop's Docker image (#55) holds only the files the server needs, packages from the workspace root included.
  ...(process.env.BUILD_STANDALONE === "true" ? { output: "standalone", outputFileTracingRoot: join(__dirname, "../..") } : {}),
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
    // Phones get a resized WebP instead of the full photo (EC-261). WebP only: making AVIF takes
    // several times the CPU, and the shop shares a small server with the backend.
    formats: ["image/webp"],
    qualities: [75],
    // Stored photos are at most 2000 px wide (src/lib/product-images.ts in the backend).
    deviceSizes: [420, 640, 828, 1080, 1440, 1920],
    // A changed photo gets a new address, so resized copies can be kept for a month.
    minimumCacheTTL: 60 * 60 * 24 * 31,
    maximumDiskCacheSize: 1_000_000_000,
    maximumResponseBody: 15_000_000,
    // Only our own photos: anything listed here can be resized by anyone, at our server's cost.
    remotePatterns: [
      // The public media bucket in each environment, e.g. https://media.selectedbymike.in
      ...(process.env.NEXT_PUBLIC_MEDIA_HOSTNAME
        ? [{ protocol: "https", hostname: process.env.NEXT_PUBLIC_MEDIA_HOSTNAME }]
        : []),
      ...(S3_HOSTNAME && S3_PATHNAME
        ? [
            {
              protocol: "https",
              hostname: S3_HOSTNAME,
              pathname: S3_PATHNAME,
            },
          ]
        : []),
      // Local MinIO (#30) and Medusa's old sample photos; never on a deployed shop
      ...(!localPhotos
        ? []
        : [
            { protocol: "http", hostname: "localhost" },
            { protocol: "http", hostname: "127.0.0.1" },
            { protocol: "https", hostname: "*.s3.*.amazonaws.com" },
          ]),
    ],
    // Next refuses to fetch from this computer's own addresses, where MinIO runs.
    dangerouslyAllowLocalIP: localPhotos,
  },
}

module.exports = nextConfig
