import { fontVariables } from "@lib/fonts"
import { getBaseURL } from "@lib/util/env"
import { SHARE_IMAGE } from "@lib/util/seo"
import { STORE_NAME } from "@lib/util/site"
import { Metadata } from "next"
import "styles/globals.css"

export const metadata: Metadata = {
  metadataBase: new URL(getBaseURL()),
  title: { default: `${STORE_NAME} · Hand-picked by Mike`, template: `%s · ${STORE_NAME}` },
  openGraph: { siteName: STORE_NAME, locale: "en_IN", images: [SHARE_IMAGE] },
  twitter: { card: "summary_large_image" },
}

export default function RootLayout(props: { children: React.ReactNode }) {
  return (
    <html lang="en" data-mode="light" className={fontVariables}>
      <head>
        <link rel="ucp" href="/.well-known/ucp" />
      </head>
      <body className="bg-surface-100 font-sans text-ink antialiased">
        <main className="relative">{props.children}</main>
      </body>
    </html>
  )
}
