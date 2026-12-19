/**
 * Seller notification texts (board #106). One place for the words, so each
 * channel (email, WhatsApp, SMS) says the same thing. Values from the data
 * are escaped for HTML; nothing a seller typed is rendered as markup.
 */
export const SELLER_TEMPLATES = [
  "seller-application-approved",
  "seller-application-changes",
  "seller-product-approved",
  "seller-product-sent-back",
  "seller-product-price-review",
  "seller-new-order",
  "seller-email-code",
  "newsletter-confirm",
  "shopper-otp-dev",
  "shopper-email-code",
  "shopper-phone-changed",
] as const
export type SellerTemplate = (typeof SELLER_TEMPLATES)[number]

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
const str = (v: unknown, max = 300) => String(v ?? "").slice(0, max)

const centre = () => (process.env.SELLER_CENTRE_URL || "http://localhost:8000/in/seller").replace(/\/$/, "")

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

export function renderTemplate(template: string, data: Record<string, unknown>): Rendered {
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
        [`You have a new order ${str(data.order_number, 40)}. Accept it within the time shown in Seller Centre.`],
        { label: "Open the order", path: "" }
      )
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
