# Selected by Mike: brand files

## Folders

| Folder | What | Use it for |
|---|---|---|
| `source/` | Your original Canva exports, renamed. Full Canva canvas with empty space around the logo | Keep as masters. Re-export into here when the logo changes |
| `svg/` | The same logos with the empty space cropped off | **Website, emails, documents.** Always prefer these |
| `png/` | High-res PNGs of the cropped logos, transparent background | Places that don't accept SVG (WhatsApp, some email tools, Instagram highlights) |
| `web/` | Favicon and app icons | Masters for the storefront copies (see below) |
| `social/` | `og-image.png`, 1200 × 630, on the off-white background | The preview card when a link is shared |

## Colour names

- `-ink`: near-black #1A1714 logo, for **light** backgrounds (the page, packaging)
- `-ivory`: off-white #F7F5F0 logo, for **dark** backgrounds (dark bands, footer, dark photos)

## Which logo where

| Place | File | Size on screen |
|---|---|---|
| Website header, desktop | `svg/sbm-wordmark-horizontal-ink.svg` | 32–36 px tall |
| Website header, phone | same | 24 px tall |
| Very narrow screens, app icon, Instagram avatar | `svg/sbm-mark-ink.svg` | 32 px and up |
| Footer, dark band | `svg/sbm-wordmark-*-ivory.svg` | — |
| Packaging, thank-you card | `svg/sbm-wordmark-stacked-ink.svg` | — |
| Browser tab | `web/favicon.ico` + `web/favicon.svg` | 16–48 px |
| iPhone home screen | `web/apple-touch-icon.png` | 180 px |
| Android / installable app | `web/icon-192.png`, `icon-512.png`, `icon-512-maskable.png` | — |

## Rules

- Don't put the wordmark under 24 px tall: "by" and the small stars stop being readable.
- The favicon uses only the large star on an ink square. The full four-star mark turns into a smudge at 16 px.
- Don't recolour, stretch, outline or add shadows. Only ink or ivory.

## Where the storefront uses them

These folders are the masters. The storefront keeps its own copies so the app has no dependency on this folder. When a logo changes, update the master here, then copy it over:

| Master | Storefront copy | Served at |
|---|---|---|
| `web/favicon.ico` | `petals/apps/storefront/src/app/favicon.ico` | `/favicon.ico` |
| `web/favicon.svg` | `petals/apps/storefront/src/app/icon.svg` | `/icon.svg` (Next.js `icon` convention) |
| `web/apple-touch-icon.png` | `petals/apps/storefront/src/app/apple-icon.png` | `/apple-icon.png` |
| `social/og-image.png` | `petals/apps/storefront/src/app/opengraph-image.png` and `twitter-image.png` | link previews |
| `web/icon-192.png`, `icon-512.png`, `icon-512-maskable.png` | `petals/apps/storefront/public/icons/` | `/icons/...` (web app manifest) |
| `svg/sbm-wordmark-*.svg`, `svg/sbm-mark-*.svg` | `petals/apps/storefront/public/brand/` | `/brand/...` (header, footer) |

The original Canva export zip was removed: its 8 files are identical to `source/`.
