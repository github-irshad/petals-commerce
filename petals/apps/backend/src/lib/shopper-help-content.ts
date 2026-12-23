import type { HelpSeed } from "./seller-help-content"

/*
 * Starter questions for the shop's help centre (board #184). Seeded once by
 * the sbm-shopper-help migration script; after that the admin edits them in
 * Help texts → Shop help centre (/app/help). `pages` are the help topics:
 * common (Common questions on /help), orders, returns, payments, account,
 * lab-reports, selling. Only what the shop does today (December 2026);
 * update them as returns (#183), cancellations (#44) and SMS updates (#92)
 * arrive.
 */
export const SHOPPER_HELP_TOPICS = ["common", "orders", "returns", "payments", "account", "lab-reports", "selling"] as const

export const SHOPPER_HELP: Extract<HelpSeed, { kind: "faq" }>[] = [
  { kind: "faq", pages: ["common", "orders"], title: "Where is my order?", body: "Open Account, then Orders. Each package has its own status and tracking number once it ships, because each seller sends their own items. If you've confirmed an email, we also email you when a package ships and when it's delivered." },
  { kind: "faq", pages: ["common", "orders"], title: "Why did my order come in two packages?", body: "Selected by Mike is a marketplace: each product is sold and shipped by its own verified seller. Items from different sellers arrive separately, each with its own tracking and invoice." },
  { kind: "faq", pages: ["common", "returns"], title: "How do returns work?", body: "Each product page says whether it can be returned and for how long: \"Returnable within N days of delivery\" or \"Not returnable\". Your order page shows the last day for each item. To return something, report a problem about that order and choose \"Return or refund\"; we'll arrange it with the seller." },
  { kind: "faq", pages: ["common", "returns"], title: "When will I get my refund?", body: "Online payments are refunded to the card, UPI or account you paid with. For cash on delivery orders we ask for your UPI ID or bank account. How long it takes to show depends on your bank or payment app." },
  { kind: "faq", pages: ["common", "payments"], title: "Why can't I use cash on delivery?", body: "Cash on delivery (COD) depends on the items, the seller, the order value and your pincode. When it isn't available, checkout tells you why." },
  { kind: "faq", pages: ["payments"], title: "Is there a fee for cash on delivery?", body: "Checkout shows any cash on delivery fee before you place the order, and your order page shows it apart from delivery." },
  { kind: "faq", pages: ["common", "lab-reports"], title: "How do I read a product's lab report?", body: "Skin and hair care products show \"Lab report available\" on the product page. Open it to see the report from the testing lab, with the lab's name and the report date." },
  { kind: "faq", pages: ["lab-reports"], title: "I reacted to a product. What should I do?", body: "Stop using it and see a doctor if you need to. Then report a problem about that order, with a photo of the pack showing the batch number, so we can look into it with the seller." },
  { kind: "faq", pages: ["account"], title: "My sign-in code isn't arriving", body: "Codes are sent to your mobile number. Wait for the timer before asking for a new one. After 3 wrong codes, sign-in pauses for 15 minutes, and you can ask for up to 10 codes a day." },
  { kind: "faq", pages: ["account"], title: "How do I change my mobile number?", body: "Open Account, then Profile, and choose to change your number. We send one code to your current number and one to the new number to confirm both are yours." },
  { kind: "faq", pages: ["account"], title: "How do I download my data or delete my account?", body: "Both are in your account. Deleting needs a code sent to your mobile number, can't be undone, and waits until any order in progress is complete." },
  { kind: "faq", pages: ["orders", "common"], title: "Who are the sellers?", body: "Every product is hand-picked by Mike and sold by a verified seller. Each package on your order page shows which seller it's from." },
  { kind: "faq", pages: ["selling"], title: "How do I sell on Selected by Mike?", body: "Apply from Sell with us at the bottom of any page. You'll need your GSTIN, PAN, bank account and pickup address. Our team checks every seller before they can list products." },
  { kind: "faq", pages: ["account", "orders"], title: "How do I complain to the grievance officer?", body: "Use \"Write to the grievance officer\" in the help centre. We acknowledge every complaint within 48 hours and resolve it within one month." },
]
