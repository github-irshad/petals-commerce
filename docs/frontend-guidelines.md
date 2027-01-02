# Frontend guidelines

How the storefront, Seller Centre and admin should look and behave. This file turns the **Selected by Mike** design system (Claude artifact, "Editorial Catalogue") and the **Storefront Pages** design canvas into rules for code.

If this file and the design system disagree, the design system wins. Fix this file in the same PR that notices it.

Related: [PRD.md](PRD.md), [app-flow.md](app-flow.md), [architecture.md](architecture.md), root [CLAUDE.md](../CLAUDE.md).

---

## 1. The one rule

**The brand is neutral, so the products supply the colour.** A red bag, a green serum and an indigo kurta must all look right on the same page. The frame (backgrounds, type, buttons) never changes; the product photo is the only variable.

Three consequences you will hit every day:

1. Near-monochrome UI: ink on warm off-white. No coloured buttons, no coloured icons.
2. Square shapes and hairline borders. No rounded cards, no drop shadows.
3. One accent (cognac) that belongs to Mike alone and covers under 2% of any screen.

---

## 2. Design tokens

All values come from `tokens.json` in the design system. Put them in one place in code (Tailwind theme + CSS variables, see section 9) and never write a raw hex value in a component.

### 2.1 Colour

| Token | Value | Use it for | Never |
|---|---|---|---|
| `surface-0` | `#FFFFFF` | Inputs, drawers, the thank-you card | Page background |
| `surface-100` | `#F7F5F0` | Every page background | Product images |
| `surface-200` | `#EFECE6` | Alternate sections, footer, quiet panels | Text background inside a card |
| `photo-bg` | `#ECEAE6` | Product-image tiles and image placeholders (matches the studio backdrop) | Text panels |
| `line` | `#DDD8CF` | Hairlines, card borders | Decoration |
| `line-strong` | `#8C8477` | Input and outline-button borders, swatch rings (3.4:1) | Body text |
| `ink` | `#1A1714` | Text, icons, **all primary buttons** | Large backgrounds (use `band`) |
| `ink-muted` | `#5E574F` | Captions, meta, caps labels (6.5:1) | Prices, button text |
| `band` | `#1C1916` | Dark bands, at most two per page, full width | Whole pages, product grids |
| `band-ink` | `#F3EFE8` | Text and primary buttons on `band` | Light surfaces |
| `band-muted` | `#B9B0A3` | Secondary text on `band` (8:1) | Light surfaces |
| `cognac` | `#9A5B2E` | **Only** the Mike's pick badge, Mike's signature and the hover/active link underline | Buttons, backgrounds, icons, headlines, sale prices |
| `success` | `#2F6B45` | In stock, order confirmed. Small text and icons | Decoration, buttons |
| `error` | `#A33A2E` | Form errors, out of stock. Small text and icons | Decoration, sale prices |

The logo files use ink `#1A1714` and ivory `#F7F5F0` only.

### 2.2 Type

| Family | Token | Weights | Role |
|---|---|---|---|
| Cormorant Garamond | `font-display` | 600 | Headlines, product name on the product page, category tiles |
| Inter | `font-sans` | 400, 500, 600 | Everything else: navigation, body, prices, buttons, labels |
| Caveat | `font-script` | 700 | Mike's signature only (placeholder until the real signature SVG exists) |

| Style | Size / line height | Weight | Notes |
|---|---|---|---|
| `display-xl` | 72 / 72 (phones 44) | 600, `-0.01em` | Hero headline, once per page |
| `display-l` | 48 / 52 (phones 34) | 600 | Section and band headlines |
| `heading` | 32 / 38 | 600 | Product name on the product page, story headings |
| `heading-s` | 24 / 30 | 600 | Editorial card titles, category tile names |
| `body-l` | 17 / 28 | 400 | Story copy, product descriptions |
| `body` | 15 / 24 | 400 | Default UI and body text (stays 15 on phones) |
| `body-s` | 13 / 20 | 400 | Product-card names (at 500), captions, footer links |
| `label` | 11 / 16 | 600, `0.16em`, uppercase | Caps labels above headings: `NEW IN`, `MIKE'S PICK` |
| `price` | 15 / 20 | 500, tabular figures | Prices |
| `button` | 12 / 16 | 600, `0.12em`, uppercase | Button text |
| `signature` | 28 / 28 | 700 | Mike's sign-off only |

Rules:

- Never set body text in the serif.
- Product names on **cards** are sans (calm grids). On the product page the name is serif `heading`.
- Write labels and buttons in sentence case in markup; CSS makes them uppercase (screen readers read them normally).
- Self-host the three families with `next/font/google` (no Google Fonts `<link>` or `@import` in production) and load only the weights above.

### 2.3 Spacing

| Token | Value | Typical use |
|---|---|---|
| `space-1` | 4px | Icon-to-text gap |
| `space-2` | 8px | Label-to-heading gap, badge padding |
| `space-3` | 12px | Inside the product-card text block |
| `space-4` | 16px | Card gaps and page margin on phones, input padding |
| `space-6` | 24px | Product-grid gap on desktop |
| `space-8` | 32px | Heading block to its grid; tablet page margin |
| `space-12` | 48px | Page margin on desktop |
| `space-16` | 64px | Inside dark bands; between sections on phones |
| `space-24` | 96px | Between page sections on desktop |

Use only these steps. Whitespace is the luxury: when something needs to stand out, add space or a band, not colour.

### 2.4 Radius and shadow

| Token | Value | Use |
|---|---|---|
| `radius-none` | 0 | Buttons, images, tiles, bands, cards (the default) |
| `radius-sm` | 2px | Inputs, badges, the price tag |
| `radius-full` | 9999px | Colour swatches, icon-only buttons, the seal |
| `shadow-overlay` | `0 12px 40px rgba(26,23,20,0.12)` | Drawers and the mini-cart only |

Borders, not shadows. Everything else is separated by `line` hairlines.

---

## 3. Layout and breakpoints

### 3.1 Ranges

| Range | Devices | Layout |
|---|---|---|
| < 600px | Phones, fold cover screens (344–412) | Menu button, 24px wordmark, 16px margins, 2-column grids, photos first, sticky Add to bag bar |
| 600–767px | Unfolded foldables (~690) | Menu button, 32px margins, 3-column grids, product page stacked, sticky Add to bag bar |
| 768–1023px | Tablets portrait (800, 820) | Menu button, 32px margins, 3-column grids, product page in two columns |
| ≥ 1024px | Tablets landscape (1180, 1280), laptops, desktops | Full navigation, 48px margins, 4-column grids |

Max content width is 1440px; the layout is fluid between breakpoints.

### 3.2 Widths we test

Every shopper and seller screen is checked at **360, 393, 412, 690, 820, 1180 and 1440** (the CLAUDE.md set). The design system also names 344 (fold cover), 800 (tablet) and 1280 (landscape tablet); check those for the header, product grid, product page and checkout.

360 is the most common Indian phone width. Design there first.

### 3.3 Grids and page shape

- Product grid: 4 / 3 / 2 columns (desktop / tablet / phone), gap `space-6` (phones `space-4`). Every product image is **4:5**.
- Category tiles: 3:4, four across on desktop, two on phones, gap `space-4`.
- A page has **at most two dark bands**. Bands hold editorial content (an edit, the Meet Mike story, a new category), never a product grid or a discount.
- Homepage order: announcement bar, header, hero, category tiles, Mike's picks grid, dark band, service strip, newsletter, footer.

---

## 4. Components

These match the components in the design system. Build each once in the shared component folder and reuse it.

| Component | Key rules |
|---|---|
| **Button** | 48px tall, `space-8` side padding, square, `button` text style. Variants: primary (ink), outline (ink border), inverse (on bands), link (underline turns cognac on hover), disabled (`surface-200`, `ink-muted`). One primary per view. Full width on phones in product pages and the cart. Never cognac, rounded, gradient or shadowed. |
| **Header** | Announcement bar on `band` (one service fact, never a countdown), then nav left, wordmark centred, icons right (search, account, wishlist, bag). Wordmark 32–36px tall on desktop, 24px on phones; below 360px swap to the mark. Sticky with a `line` bottom border; the announcement bar scrolls away. Phones: menu button left, keep search and bag visible. |
| **ProductCard** | 4:5 image on `photo-bg`, caps category label, name (`body-s` 500, one line then truncate), the **why Mike picked it** line (required, under 70 characters, `ink-muted`), price. Desktop hover swaps to shot 2; no zoom, lift or shadow. Wishlist heart top-right (44px target, `aria-label`). Mike's pick badge top-left when it applies. |
| **MikesPick** | Cognac badge, text always "Mike's pick", 12px inset top-left. At most one in four products in a grid. Never on sale items. |
| **CategoryTile** | 3:4 lifestyle photo, serif name, "Shop" label. On dark photos use a `band` scrim at 70% and `band-ink` text. |
| **DarkBand** | Caps label (`band-muted`), `display-l` headline (`band-ink`), one short paragraph, one inverse button. Padding `space-16` / `space-12`; stacks on phones. |
| **ServiceStrip** | Four short promises between hairlines; "Hand-picked by Mike" first, "Verified sellers" second. 2×2 on phones. |
| **FormControls** | Input: 48px, `surface-0`, `line-strong` border, `radius-sm`, caps label above. Swatches: 28px circles, selected gets an ink ring, colour name in the label and `aria-label`. Sizes: 48×44 squares, selected filled ink, unavailable struck through and disabled, size guide link beside the label. |
| **Drawer / mini-cart** | `surface-0`, `shadow-overlay`, focus trapped, closes on Escape. |

### Icons

Lucide at 1.5px stroke, 24px box, square line caps, `ink` (`band-ink` on bands). No filled icons, no emoji, no coloured icons. Icon-only buttons are 44px round targets with an `aria-label`.

### Logo

Use the files in `petals/apps/storefront/public/brand/` (horizontal and stacked wordmarks, the four-star mark, ink and ivory), served at `/brand/<file>.svg`. Masters live in `brand/selected-by-mike/`. Ink on light surfaces, ivory on `band` and dark photos. Wordmark at least 24px tall, mark at least 32px. Never cognac, never recoloured, stretched, outlined or shadowed. Clear space at least the height of the "M" in "Mike". The header link has `aria-label="Selected by Mike, home"`.

### Images

- Always `next/image` with fixed sizes, WebP/AVIF, lazy below the fold, `photo-bg` as the placeholder background so loading and loaded tiles match.
- Product photos are 4:5, 2000 × 2500 source, on the `#ECEAE6` backdrop (see the Photography section of the design system). Never put text or watermarks on product images.
- Alt text names the product and colour: "Tan full-grain leather tote, front view".

---

## 5. UI states

Every shopper and seller screen handles all ten states. Never a blank screen, a spinner with no text, or a raw error code. Build them as shared components (`<EmptyState>`, `<ErrorState>`, `<Skeleton>` and friends) and pass in the copy.

| # | State | What it looks like | Example copy |
|---|---|---|---|
| 1 | **Empty** | Caps label, serif title, one line of help, one primary and optional secondary button | "Your bag is empty." / "Nothing saved yet." / "No orders yet." |
| 2 | **Loading** | Skeletons in the final layout: `photo-bg` 4:5 tiles and `surface-200` text bars. No spinners for page content. `aria-busy` and a hidden "Loading products" label. Between pages, a thin cognac line at the top of the shop from 150 ms after a click, sort, filter or search until the page is there (`PageLoading`; in new links use `LocalizedClientLink` or put `<LinkLoading />` inside, and `useLoadingRouter` instead of `router.push`). Not every page has a skeleton: with a `loading.tsx` an unknown address answers 200 instead of 404, so product pages don't have one | — |
| 3 | **Error** | Friendly title, what to do next, "Try again". Error sent to Sentry, never shown raw. 404 and 503 get full pages | "The store is down for a short update. Your bag and wishlist are saved." |
| 4 | **No internet** | Full-page or inline notice, retries automatically when the connection returns | "Check your Wi-Fi or mobile data…" |
| 5 | **Slow network** | After ~5 s keep the skeleton and add a quiet notice with Retry | "This is taking longer than usual. Your connection may be slow; we're still trying." |
| 6 | **No results** | Repeat the query, suggest fixes, offer "Request a product", then show Mike's picks | 'Nothing for "silk saree" yet.' |
| 7 | **Permission denied** | 403 page with "Switch account" and "Back to home" | "This page isn't available to this account." |
| 8 | **Session expired** | Dialog or page; say bag and wishlist are saved; "Sign in again" and "Keep browsing" | "You've been signed out…" |
| 9 | **Inline form validation** | Error under the field in `error` colour with an icon (never colour alone), plus a summary at the top ("2 things need fixing") linked to each field. Validate on blur and submit, not on every key | "Enter a 10-digit mobile number. This one has 9." |
| 10 | **Success** | Clear confirmation with the next step; order success is a full page | "Thank you, [First name]. Order #[ORDER-ID] is confirmed." |

Also: buttons show a pending state while a request runs (disabled + label like "Adding…") and add to bag is optimistic.

---

## 6. Voice and content in the UI

- Mike is a friend with good taste, not a salesman. Short sentences, sentence case, no exclamation marks, no vague adjectives ("premium", "luxury").
- Say **"Hand-picked by Mike"** and **"Verified sellers"**. Never "checked by Mike", "inspected", "tested by us" or "every item verified".
- Products keep their own brand names. We curate; we never rebrand.
- No discount shouting: no "% OFF" chips, countdown timers or red prices. A sale shows the new price in ink and the old one in `ink-muted` with a strikethrough.
- Prices: `₹2,490`, Indian digit grouping (`₹1,24,900`), no `.00`. Format with `Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 })`.
- Returns are per product: "Returnable within [X] days" or "Not returnable". Never "easy returns" site-wide.
- "Lab report available" (flask icon) only on skin care and hair care.
- Mike's signature appears only on the pick badge area, the thank-you card and the end of the Meet Mike story.

---

## 7. Accessibility

- Text 4.5:1 on its surface (labels included); borders and focus rings 3:1.
- Every focusable element shows a 2px `ink` focus ring with offset (`band-ink` on bands). Use `:focus-visible`; never remove outlines.
- Touch targets at least 44 × 44px.
- Colour is never the only signal (errors have icons and text, swatches have names).
- Semantic HTML first: one `h1` per page, landmarks, real `<button>` and `<a>`. Dialogs and drawers trap focus and return it on close.
- Respect `prefers-reduced-motion`. Motion stays subtle (fades, no bouncing).

---

## 8. Surfaces

### 8.1 Storefront (`apps/storefront`, shopper)

Everything above applies in full. Server-render product, category and seller pages. Use dynamic imports for heavy pieces (gallery, zoom). Third-party scripts load with `next/script` after the page.

### 8.2 Seller Centre (`/seller` route group in the storefront)

Same tokens, fonts, buttons and states as the storefront, so the brand feels like one company. Differences, following the Seller Centre page in the design canvas:

- Denser: `body` and `body-s` most of the time, `heading` for page titles, display sizes not used.
- Left sidebar navigation with counts on desktop (≥ 1024px), menu button below.
- Tables and lists use hairlines and `surface-0` rows; status shown as small text plus icon (`success` / `error` / `ink-muted`), never coloured pills.
- Onboarding is a 5-step form with "Save and finish later" and a visible step count. Document uploads state the limits ("PDF or photo, up to 10 MB each") and that they are stored encrypted.
- Deadlines (dispatch SLA, return reply-by) are shown as text with the exact time.
- No Mike's pick badge and no dark bands in Seller Centre.

**Built so far (board #101):** `/[country]/seller/join` (apply), `/seller/login`, `/seller/onboarding` (progress, then the review status page), `/seller/onboarding/{business,pickup-address,bank,documents}`. Code: pages in `src/app/[countryCode]/(seller)/seller`, screens in `src/modules/seller`, server code in `src/lib/seller`. The seller's token is kept in its own HTTP-only, SameSite=Strict cookie (`_sbm_seller_jwt`) and every call goes from the Next.js server to `/seller/v1` (server actions; document uploads go through `POST /api/seller/documents` so 10 MB files aren't held to the server-action body limit). Turnstile shows when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set. Step 5 (agreement, #103) is shown as "opens soon".

### 8.3 Admin (Medusa dashboard at `/app`)

The admin keeps Medusa's own UI (`@medusajs/ui`). Don't restyle it with our tokens; it is an internal tool and upgrades are easier when it stays stock. Admin widgets and routes we add use `@medusajs/ui` components only. The only brand touch is the logo where the dashboard allows it.

---

## 9. Implementation notes

- **Shared UI kit (built, board #82):** `petals/apps/storefront/src/modules/ui`, imported as `@modules/ui`. Buttons, `Field`, `FormErrorSummary`, `Price`/`formatInr`, `MikesPickBadge`, `CapsLabel`, `Signature`, `Icon`, skeletons, `StatePanel` and the ready-made states (`EmptyState`, `ErrorState`, `NotFoundState`, `ServiceUnavailableState`, `NoResultsState`, `NoAccessState`, `SessionExpiredState`, `SuccessState`), plus `OfflineBanner` and `SlowNetworkNotice`. Preview every component and state at `/in/ui-kit` in development (not served in production).

- **Tokens in code:** add the colour, spacing, radius, shadow and font tokens to `petals/apps/storefront/tailwind.config.js` (`theme.extend`) with the exact names above (`bg-surface-100`, `text-ink-muted`, `p-space-4` or the matching Tailwind step), and expose them as CSS variables in `src/styles/globals.css` for non-Tailwind CSS. One source; no hex values in components.
- **Breakpoints in Tailwind:** replace the starter's `screens` with the ranges in 3.1 (`sm: 600px`, `md: 768px`, `lg: 1024px`, `xl: 1440px`), mobile first.
- **Starter code:** the Medusa starter ships its own grey palette, rounded corners and components. Replace them as each screen is rebuilt; don't mix starter styles and ours on one screen.
- **Fonts:** `next/font/google` for Cormorant Garamond (500, 600) and Inter (400, 500, 600), exposed as `--font-display` and `--font-sans`. Two small files in `src/styles/fonts/` (#67): the ₹ sign of Inter (`--font-rupee`), and the letters of "— Mike" in Caveat (`--font-script`), so any other text in that font needs a new file. Caveat loads only on pages that show the signature.
- **Shared states:** one folder for state components; every data-fetching screen uses them.
- **Seller rich text** is sanitised before render (see CLAUDE.md).
- **Checks before a UI PR:** the ten widths in 3.2, keyboard-only pass, all ten states reachable, no raw hex, `npm run lint && npm run typecheck`.
