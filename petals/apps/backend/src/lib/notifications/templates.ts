/**
 * Seller notification texts (board #106). One place for the words, so each
 * channel (email, WhatsApp, SMS) says the same thing. Values from the data
 * are escaped for HTML; nothing a seller typed is rendered as markup.
 */
export const SELLER_TEMPLATES = [
  "seller-application-approved",
  "seller-application-changes",
  "seller-application-rejected",
  "seller-product-approved",
  "seller-product-sent-back",
  "seller-product-price-review",
  "seller-new-order",
  "seller-order-cancelled",
  "seller-return-request",
  "seller-change-requested",
  "seller-change-decided",
  "seller-account-notice",
  "seller-health-action",
  "seller-email-code",
  "newsletter-confirm",
  "shopper-otp-dev",
  "shopper-email-code",
  "shopper-phone-changed",
  "shopper-order-placed",
  "shopper-order-shipped",
  "shopper-order-delivered",
  "shopper-order-cancelled",
  "shopper-return-requested",
  "shopper-return-received",
  "shopper-grievance-received",
  "shopper-ticket-reply",
] as const
export type SellerTemplate = (typeof SELLER_TEMPLATES)[number]

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
const str = (v: unknown, max = 300) => String(v ?? "").slice(0, max)

const centre = () => (process.env.SELLER_CENTRE_URL || "http://localhost:8000/in/seller").replace(/\/$/, "")

/** What a seller asked to change (#131), in words. */
const CHANGE_WORDS: Record<string, string> = { bank: "bank account", business: "business", close: "account" }

/** Seller performance steps (#129): subject, and what it means. */
const HEALTH_WORDS: Record<string, [string, string]> = {
  warning: ["A warning about your seller account", ""],
  restricted: ["You can't add new products for now", "Your live products stay on sale. You can appeal in Performance."],
  paused: ["Your seller account is paused", "Orders you already have must still ship on time. You can appeal in Performance."],
  suspended: ["Your seller account is suspended", "Your products are off sale and Seller Centre is closed to you. Reply to seller support if you think this is a mistake."],
  lifted: ["Your seller account is back to normal", ""],
  appeal_rejected: ["Our answer to your appeal", "The step on your account stays."],
}

type Rendered = { subject: string; text: string; html: string; short: string }

function message(subject: string, lines: string[], link: { label: string; path: string }): Rendered {
  const url = `${centre()}${link.path}`
  const text = [...lines, "", `${link.label}: ${url}`, "", "Selected by Mike · Seller Centre"].join("\n")
  const html = `<div style="font-family:Inter,Arial,sans-serif;color:#1a1714;max-width:560px">
${lines.map((l) => `<p style="font-size:15px;line-height:24px;margin:0 0 12px">${esc(l)}</p>`).join("\n")}
<p style="margin:20px 0"><a href="${esc(url)}" style="background:#1a1714;color:#f7f5f0;padding:12px 20px;text-decoration:none;font-size:12px;letter-spacing:.12em;text-transform:uppercase">${esc(link.label)}</a></p>
<p style="font-size:12px;color:#5e574f">Selected by Mike · Seller Centre</p></div>`
  return { subject, text, html, short: `${subject}. ${lines[0] ?? ""} ${url}`.slice(0, 480) }
}

/*
 * Shopper order emails (#46). Shopper wording and the shop's link, never
 * Seller Centre. Only our own order data goes in (numbers, seller names,
 * item titles, dates), escaped like everything else.
 */
const shop = () => (process.env.STOREFRONT_URL || "http://localhost:8000/in").replace(/\/$/, "")
const rupees = (v: unknown) => `₹${Number(v ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const ymd = (v: unknown) => {
  const s = str(v, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : ""
}
type PackageData = { seller?: unknown; items?: unknown; arrives_to?: unknown }
const packagesOf = (data: Record<string, unknown>) => (Array.isArray(data.packages) ? (data.packages as PackageData[]).slice(0, 20) : [])
const itemsText = (p: PackageData) => (Array.isArray(p.items) ? (p.items as unknown[]).slice(0, 20).map((i) => str(i, 160)) : []).join(", ")

function shopperMessage(subject: string, lines: string[], orderId: unknown): Rendered {
  const id = str(orderId, 80).replace(/[^A-Za-z0-9_]/g, "")
  const url = `${shop()}/account/orders${id ? `/details/${id}` : ""}`
  const label = "See your order"
  const text = [...lines, "", `${label}: ${url}`, "", "Hand-picked by Mike · Verified sellers", "Selected by Mike"].join("\n")
  const html = `<div style="font-family:Inter,Arial,sans-serif;color:#1a1714;max-width:560px">
${lines.map((l) => `<p style="font-size:15px;line-height:24px;margin:0 0 12px">${esc(l)}</p>`).join("\n")}
<p style="margin:20px 0"><a href="${esc(url)}" style="background:#1a1714;color:#f7f5f0;padding:12px 20px;text-decoration:none;font-size:12px;letter-spacing:.12em;text-transform:uppercase">${esc(label)}</a></p>
<p style="font-size:12px;color:#5e574f">Hand-picked by Mike · Verified sellers<br>Selected by Mike</p></div>`
  return { subject, text, html, short: `${subject}. ${url}`.slice(0, 480) }
}

function shopperOrder(template: string, data: Record<string, unknown>): Rendered | null {
  const number = str(data.order_number, 40)
  const hi = data.first_name ? `Hi ${str(data.first_name, 60)},` : "Hello,"
  const pkgs = packagesOf(data)
  const one = pkgs[0] ?? {}
  const seller = one.seller ? str(one.seller, 120) : "The seller"
  switch (template) {
    case "shopper-order-placed": {
      const lines = [
        hi,
        `Thank you. Order #${number} is confirmed: ${rupees(data.total)}${data.cod ? ", to pay on delivery" : ", paid"}.`,
        ...pkgs.map((p, i) => `${pkgs.length > 1 ? `Package ${i + 1}: ` : ""}${itemsText(p)}${p.seller ? `, from ${str(p.seller, 120)}` : ""}${ymd(p.arrives_to) ? `. Arrives by ${ymd(p.arrives_to)}` : ""}.`),
        ...(pkgs.length > 1 ? ["Each seller ships their own package, so they may arrive on different days."] : []),
        "We'll email you again when it ships.",
      ]
      return shopperMessage(`Order #${number} is confirmed`, lines, data.order_id)
    }
    case "shopper-order-shipped":
      return shopperMessage(
        `Your package from order #${number} has shipped`,
        [hi, `${seller} has shipped ${itemsText(one) || "your package"}.`, ...(ymd(one.arrives_to) ? [`It should arrive by ${ymd(one.arrives_to)}.`] : []), "You can follow it from your order page."],
        data.order_id
      )
    case "shopper-order-delivered":
      return shopperMessage(
        `Your package from order #${number} was delivered`,
        [hi, `${itemsText(one) || "Your package"} from ${seller === "The seller" ? "your order" : seller} was delivered.`, "If something isn't right, you can ask for a return from your order page while the return window is open."],
        data.order_id
      )
    case "shopper-order-cancelled":
      return shopperMessage(
        `Part of order #${number} was cancelled`,
        [hi, `${itemsText(one) || "A package"} from order #${number} was cancelled.`, data.cod ? "Nothing was charged for it." : "Any money you paid for it will be refunded to your original payment method."],
        data.order_id
      )
    case "shopper-return-requested":
      return shopperMessage(
        `We've got your return request for order #${number}`,
        [hi, `Your return for ${itemsText(one) || "your item"} is requested.`, "We'll tell you when the pickup is booked and when the refund is on its way."],
        data.order_id
      )
    case "shopper-return-received":
      return shopperMessage(
        `Your return for order #${number} has arrived`,
        [hi, `${seller} has received your return of ${itemsText(one) || "your item"}.`, "Your refund is on its way once it passes the check."],
        data.order_id
      )
    default:
      return null
  }
}

/*
 * Grievance acknowledgement (#47). Only our own words, the reference and
 * dates, and the grievance officer from brand settings: nothing the person
 * typed on the form, so it can't carry someone else's message.
 */
const whenIn = (v: unknown, withTime: boolean) => {
  const d = new Date(str(v, 40))
  if (Number.isNaN(d.getTime())) return ""
  const day = { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" } as const
  return withTime ? d.toLocaleString("en-IN", { ...day, hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString("en-IN", day)
}

function grievanceReceived(data: Record<string, unknown>): Rendered {
  const ref = str(data.reference, 20).replace(/[^A-Z0-9-]/g, "")
  const brand = str(data.brand_name, 80) || "Selected by Mike"
  const officer = data.officer_name ? str(data.officer_name, 120) : null
  const officerEmail = data.officer_email ? str(data.officer_email, 254) : null
  const resolveBy = whenIn(data.resolve_by, false)
  const subject = `We've received your complaint ${ref}`
  const lines = [
    "Hello,",
    `This confirms we received your complaint on ${whenIn(data.filed_at, true)}. Your reference is ${ref}.`,
    `Our grievance officer${officer ? `, ${officer},` : ""} will look into it and reply to you. We will resolve it by ${resolveBy}, within one month, as the Consumer Protection (E-Commerce) Rules, 2020 require.`,
    officerEmail ? `To add anything, write to ${officerEmail} and quote ${ref}.` : `To add anything, quote ${ref} when you contact us.`,
    // Never the complaint itself: anyone can type any address into the form (EC-283).
    `For your copy of the complaint, use the page you saw after sending it, or ${officerEmail ? `ask us at ${officerEmail}` : "ask us"}.`,
    "If you didn't send this complaint, you can ignore this email.",
  ]
  const text = [...lines, "", brand].join("\n")
  const html = `<div style="font-family:Inter,Arial,sans-serif;color:#1a1714;max-width:560px">
${lines.map((l) => `<p style="font-size:15px;line-height:24px;margin:0 0 12px">${esc(l)}</p>`).join("\n")}
<p style="font-size:12px;color:#5e574f">${esc(brand)}</p></div>`
  return { subject, text, html, short: `${subject}. We will resolve it by ${resolveBy}.` }
}

/*
 * "You have a reply" (#186). Never the reply itself (it can hold personal
 * details): the reference and a link; the shopper signs in to read it.
 */
function ticketReply(data: Record<string, unknown>): Rendered {
  const ref = str(data.reference, 20).replace(/[^A-Z0-9-]/g, "")
  const id = str(data.ticket_id, 80).replace(/[^A-Za-z0-9_]/g, "")
  const url = `${shop()}/help/tickets${id ? `/${id}` : ""}`
  const subject = `There's a reply on your ticket ${ref}`
  const lines = ["Hello,", `Our team has replied on your ticket ${ref}.`, "Sign in to read it and reply. For your privacy, we don't put the message in this email."]
  const label = "Read the reply"
  const text = [...lines, "", `${label}: ${url}`, "", "Hand-picked by Mike · Verified sellers", "Selected by Mike"].join("\n")
  const html = `<div style="font-family:Inter,Arial,sans-serif;color:#1a1714;max-width:560px">
${lines.map((l) => `<p style="font-size:15px;line-height:24px;margin:0 0 12px">${esc(l)}</p>`).join("\n")}
<p style="margin:20px 0"><a href="${esc(url)}" style="background:#1a1714;color:#f7f5f0;padding:12px 20px;text-decoration:none;font-size:12px;letter-spacing:.12em;text-transform:uppercase">${esc(label)}</a></p>
<p style="font-size:12px;color:#5e574f">Hand-picked by Mike · Verified sellers<br>Selected by Mike</p></div>`
  return { subject, text, html, short: `${subject}. ${url}`.slice(0, 480) }
}

export function renderTemplate(template: string, data: Record<string, unknown>): Rendered {
  if (template === "shopper-grievance-received") return grievanceReceived(data)
  if (template === "shopper-ticket-reply") return ticketReply(data)
  const order = shopperOrder(template, data)
  if (order) return order
  const product = str(data.product_title, 120)
  switch (template as SellerTemplate) {
    case "seller-application-approved":
      return message(
        "Your seller application is approved",
        ["Welcome to Selected by Mike. Your seller account is approved.", "You can start adding products in Seller Centre."],
        { label: "Open Seller Centre", path: "/onboarding" }
      )
    case "seller-application-changes":
      return message(
        "A few things to fix in your application",
        ["Our team looked at your application and needs a few changes.", ...(data.note ? [`Their note: ${str(data.note, 1000)}`] : [])],
        { label: "See what to fix", path: "/onboarding" }
      )
    case "seller-application-rejected":
      return message(
        "Your seller application wasn't accepted",
        [
          "Thank you for applying to sell on Selected by Mike. We can't accept your application, and the account is now closed.",
          ...(data.note ? [`Reason: ${str(data.note, 1000)}`] : []),
          "If you think this is a mistake, contact seller support.",
        ],
        { label: "Selling on Selected by Mike", path: "" }
      )
    case "seller-product-approved":
      return message(`${product} is live`, [`${product} is approved and now on sale.`], { label: "Open Seller Centre", path: "" })
    case "seller-product-sent-back":
      return message(
        `${product} needs changes`,
        [`${product} was sent back before going live.`, ...(data.reason ? [`Reason: ${str(data.reason, 1000)}`] : [])],
        { label: "Fix it in Seller Centre", path: "" }
      )
    case "seller-product-price-review":
      return message(
        `${product} is back in review`,
        [`The price of ${product} changed by more than 30% since it was approved, so it is hidden until our team checks it again.`],
        { label: "Open Seller Centre", path: "" }
      )
    case "seller-new-order":
      return message(
        `New order ${str(data.order_number, 40)}`,
        [
          `You have a new order ${str(data.order_number, 40)}. ${data.accept_by ? `Accept it by ${whenIn(new Date(str(data.accept_by, 40)).toISOString(), true)}` : "Accept it within the time shown in Seller Centre"}, or it is cancelled and the shopper is refunded.`,
        ],
        { label: "Open your orders", path: "/orders" }
      )
    case "seller-order-cancelled": {
      const number = str(data.order_number, 40)
      return message(
        `Order ${number} was cancelled`,
        data.not_accepted
          ? [`Order ${number} wasn't accepted in time, so it was cancelled and the shopper is refunded.`, "If you're away or short of stock, update your stock or set a vacation in Settings so shoppers don't order what you can't send."]
          : [`Order ${number} was cancelled${data.reason ? ` by the shopper: ${str(data.reason, 120)}` : ""}. Please don't ship it.`],
        { label: "Open your orders", path: "/orders?tab=cancelled" }
      )
    }
    case "seller-return-request":
      return message(
        `Return request on order ${str(data.order_number, 40)}`,
        [`A shopper wants to return something from order ${str(data.order_number, 40)}. ${data.reply_by ? `Reply by ${whenIn(new Date(str(data.reply_by, 40)).toISOString(), true)}` : "Reply within 24 hours"}, or our team decides for you.`],
        { label: "Review the return", path: `/returns${/^rreq_[A-Za-z0-9]{1,60}$/.test(str(data.return_id, 80)) ? `/${str(data.return_id, 80)}` : ""}` }
      )
    case "seller-change-requested": {
      const what = CHANGE_WORDS[str(data.kind, 20)] ?? "account"
      const last4 = str(data.last4, 4).replace(/\D/g, "")
      return message(
        data.kind === "close" ? "You asked to close your seller account" : `Your ${what} change is being checked`,
        [
          data.kind === "bank"
            ? `Someone signed in to your account asked to send payouts to a new bank account${last4 ? ` ending ${last4}` : ""}. Payouts are on hold for at least 24 hours while our team checks it.`
            : data.kind === "close"
              ? "Your products are off sale. Our team closes the account once every payout is settled."
              : "Our team checks your new business details. Your current details stay on invoices until then.",
          "If this wasn't you, cancel it in Settings, change your password and contact seller support right away.",
        ],
        { label: "Open Settings", path: "/settings" }
      )
    }
    case "seller-change-decided": {
      const what = CHANGE_WORDS[str(data.kind, 20)] ?? "account"
      const closed = data.kind === "close"
      if (data.approved) {
        return message(
          closed ? "Your seller account is closed" : `Your new ${what} details are in use`,
          [closed ? "Your seller account is closed. We keep the order and invoice records the law asks for. Contact seller support if you want to sell again." : `Our team checked your new ${what} details. They are in use from now.`],
          { label: "Open Seller Centre", path: closed ? "" : "/settings" }
        )
      }
      return message(
        closed ? "We couldn't close your account yet" : `Your ${what} change wasn't accepted`,
        [closed ? "Your account stays open." : `Your current ${what} details stay in use.`, ...(data.note ? [`Reason: ${str(data.note, 1000)}`] : [])],
        { label: "Open Settings", path: "/settings" }
      )
    }
    case "seller-health-action": {
      const [subject, next] = HEALTH_WORDS[str(data.kind, 30)] ?? ["An update on your seller account", ""]
      return message(subject, [str(data.reason, 1000), ...(next ? [next] : [])], { label: "Open Performance", path: "/performance" })
    }
    case "seller-account-notice": {
      const pickup = data.what === "pickup"
      return message(
        pickup ? "Your pickup address was changed" : "Your Seller Centre password was changed",
        [pickup ? "Couriers now collect your orders from the new address." : "Use the new password the next time you sign in.", "If this wasn't you, contact seller support right away."],
        { label: "Open Settings", path: "/settings" }
      )
    }
    case "seller-email-code": {
      const code = str(data.code, 6)
      return message(
        `${code} is your Seller Centre code`,
        [`Your code is ${code}. It works for 10 minutes.`, "If you didn't sign up to sell on Selected by Mike, ignore this email."],
        { label: "Open Seller Centre", path: "/onboarding" }
      )
    }
    case "shopper-email-code": {
      // Board #34: proves the shopper owns the email they added. Shopper wording, no Seller Centre link.
      const code = str(data.code, 6)
      const subject = `${code} is your Selected by Mike email code`
      const lines = [`Your code is ${code}. It works for 10 minutes.`, "Enter it in your profile to confirm this email for receipts and invoices.", "If you didn't ask for it, you can ignore this email."]
      const html = `<div style="font-family:Inter,Arial,sans-serif;color:#1a1714;max-width:560px">${lines.map((l) => `<p style="font-size:15px;line-height:24px;margin:0 0 12px">${esc(l)}</p>`).join("")}<p style="font-size:12px;color:#5e574f">Selected by Mike</p></div>`
      return { subject, text: [...lines, "", "Selected by Mike"].join("\n"), html, short: `${subject}. ${lines[0]}` }
    }
    case "shopper-phone-changed": {
      // Board #162: sent to the old number when the account moves to a new one.
      const last4 = str(data.new_phone_last4, 4).replace(/\D/g, "")
      const text = `The mobile number on your Selected by Mike account was changed to one ending ${last4}. If this wasn't you, contact us right away.`
      return { subject: "Your mobile number was changed", text, html: `<p>${esc(text)}</p>`, short: text }
    }
    case "shopper-otp-dev": {
      // Development only (lib/otp/sender.ts): stands in for the SMS.
      const code = str(data.code, 6)
      const phone = str(data.phone, 16)
      const subject = `${code} is the sign-in code for ${phone}`
      return { subject, text: `${subject}\n\n(Development: this would be sent by SMS.)`, html: `<p>${esc(subject)}</p><p>(Development: this would be sent by SMS.)</p>`, short: subject }
    }
    case "newsletter-confirm": {
      const shop = (process.env.STOREFRONT_URL || "http://localhost:8000/in").replace(/\/$/, "")
      const tok = (v: unknown) => str(v, 64).replace(/[^A-Za-z0-9_-]/g, "")
      const confirmUrl = `${shop}/newsletter/confirm?token=${tok(data.confirm_token)}`
      const unsubUrl = `${shop}/newsletter/unsubscribe?token=${tok(data.unsubscribe_token)}`
      const lines = [
        "Please confirm you'd like Mike's weekly picks: one email a week, no daily sale emails.",
        "If you didn't sign up, ignore this email and you won't hear from us.",
      ]
      const subject = "Confirm your weekly picks from Mike"
      return {
        subject,
        text: [...lines, "", `Confirm: ${confirmUrl}`, "", `Unsubscribe: ${unsubUrl}`, "", "Selected by Mike"].join("\n"),
        html: `<div style="font-family:Inter,Arial,sans-serif;color:#1a1714;max-width:560px">
${lines.map((l) => `<p style="font-size:15px;line-height:24px;margin:0 0 12px">${esc(l)}</p>`).join("\n")}
<p style="margin:20px 0"><a href="${esc(confirmUrl)}" style="background:#1a1714;color:#f7f5f0;padding:12px 20px;text-decoration:none;font-size:12px;letter-spacing:.12em;text-transform:uppercase">Confirm</a></p>
<p style="font-size:12px;color:#5e574f">Selected by Mike · <a href="${esc(unsubUrl)}" style="color:#5e574f">Unsubscribe</a></p></div>`,
        short: `${subject}: ${confirmUrl}`,
      }
    }
    default:
      return message("Update from Selected by Mike", ["There is an update in Seller Centre."], { label: "Open Seller Centre", path: "" })
  }
}
