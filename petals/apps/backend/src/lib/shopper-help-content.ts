import type { HelpSeed } from "./seller-help-content"

/*
 * Starter questions for the shop's help centre (board #184). Seeded once by
 * the sbm-shopper-help migration script; after that the admin edits them in
 * Help texts → Shop help centre (/app/help). `pages` are the help topics:
 * common (Common questions on /help), orders, returns, payments, account,
 * lab-reports, selling. The first sentence answers the question by itself:
 * search engines and assistants quote it (#62). Only what the shop does
 * today; numbers the admin can change (return window, charges) are never
 * written here. Changing a text also needs a migration script like
 * sbm-shopper-help-faqs for shops that already have it.
 */
export const SHOPPER_HELP_TOPICS = ["common", "orders", "returns", "payments", "account", "lab-reports", "selling"] as const

export const SHOPPER_HELP: (Extract<HelpSeed, { kind: "faq" }> & { rank: number })[] = [
  { kind: "faq", rank: 0, pages: ["common", "orders"], title: "Where is my order?", body: "Open Account, then Orders. Each package has its own status and tracking number once it ships, because each seller sends their own items. If you've confirmed an email, we also email you when a package ships and when it's delivered." },
  { kind: "faq", rank: 5, pages: ["common"], title: "What is Selected by Mike?", body: "Selected by Mike is an online shop in India for clothing, fabrics, footwear, bags, and skin and hair care. Every product is hand-picked by Mike and sold and shipped by a verified seller. Products keep their own brand names." },
  { kind: "faq", rank: 10, pages: ["common", "orders"], title: "Why did my order come in two packages?", body: "Selected by Mike is a marketplace: each product is sold and shipped by its own verified seller. Items from different sellers arrive separately, each with its own tracking and invoice." },
  { kind: "faq", rank: 12, pages: ["common", "orders"], title: "How much does delivery cost and how long does it take?", body: "Both depend on your pincode and the seller. Enter your pincode on a product page to see when it would arrive. Your bag shows the delivery charge for each seller's package before you pay." },
  { kind: "faq", rank: 15, pages: ["common", "orders"], title: "Can I cancel my order?", body: "Yes, free of charge until the seller has packed it: open Account, then Orders, open the order and choose \"Cancel package\". Once it's packed you can ask to cancel and our team checks if it can still be stopped. After it ships it can't be cancelled, but you can return items that are returnable." },
  { kind: "faq", rank: 20, pages: ["common", "returns"], title: "How do returns work?", body: "Open Account, then Orders, open the order and choose the items to return before the last day shown there. The seller arranges the pickup and checks the items when they arrive. Each product page says whether a product can be returned and for how long." },
  { kind: "faq", rank: 30, pages: ["common", "returns"], title: "When will I get my refund?", body: "For a cancelled package, we start the refund when it's cancelled. For a return, we start it after the seller has received and checked the item. Online payments go back to the way you paid; for cash on delivery we refund to your UPI ID. How long it then takes to show depends on your bank or payment app." },
  { kind: "faq", rank: 32, pages: ["returns"], title: "Something arrived damaged or wrong. What should I do?", body: "Return it from your order page and add photos. If it's skin or hair care, report a problem about that order within 48 hours of delivery instead, because those products can't be returned for other reasons once they're with you." },
  { kind: "faq", rank: 34, pages: ["returns"], title: "Can I exchange an item for another size?", body: "Not directly yet. Return the item if it's returnable, and place a new order for the size you want." },
  { kind: "faq", rank: 40, pages: ["common", "payments"], title: "Why can't I use cash on delivery?", body: "Cash on delivery (COD) depends on the items, the seller, the order value and your pincode. When it isn't available, checkout tells you why." },
  { kind: "faq", rank: 50, pages: ["payments"], title: "Is there a fee for cash on delivery?", body: "Checkout shows any cash on delivery fee before you place the order, and your order page shows it apart from delivery." },
  { kind: "faq", rank: 55, pages: ["payments", "orders"], title: "Where is my GST invoice?", body: "On your order page, once the package ships. Each seller issues their own invoice, so an order from two sellers has two." },
  { kind: "faq", rank: 60, pages: ["common", "lab-reports"], title: "How do I read a product's lab report?", body: "Skin and hair care products show \"Lab report available\" on the product page. Open it to see the report from the testing lab, with the lab's name and the report date." },
  { kind: "faq", rank: 70, pages: ["lab-reports"], title: "I reacted to a product. What should I do?", body: "Stop using it and see a doctor if you need to. Then report a problem about that order, with a photo of the pack showing the batch number, so we can look into it with the seller." },
  { kind: "faq", rank: 80, pages: ["account"], title: "My sign-in code isn't arriving", body: "Codes are sent to your mobile number. Wait for the timer before asking for a new one. After 3 wrong codes, sign-in pauses for 15 minutes, and you can ask for up to 10 codes a day." },
  { kind: "faq", rank: 90, pages: ["account"], title: "How do I change my mobile number?", body: "Open Account, then Profile, and choose to change your number. We send one code to your current number and one to the new number to confirm both are yours." },
  { kind: "faq", rank: 95, pages: ["account"], title: "I lost my phone. How do I sign it out?", body: "Sign in on another device, open Account, then Profile. Under \"Where you're signed in\", choose Sign out next to the lost phone." },
  { kind: "faq", rank: 100, pages: ["account"], title: "How do I download my data or delete my account?", body: "Both are in your account. Deleting needs a code sent to your mobile number, can't be undone, and waits until any order in progress is complete." },
  { kind: "faq", rank: 110, pages: ["orders", "common"], title: "Who are the sellers?", body: "Independent businesses that our team has verified: we check their GST registration, PAN and bank account before they can sell. Each package on your order page shows which seller it's from." },
  { kind: "faq", rank: 120, pages: ["selling"], title: "How do I sell on Selected by Mike?", body: "Apply from Sell with us at the bottom of any page. You'll need your GSTIN, PAN, bank account and pickup address. Our team checks every seller before they can list products." },
  { kind: "faq", rank: 130, pages: ["account", "orders"], title: "How do I complain to the grievance officer?", body: "Use \"Write to the grievance officer\" in the help centre. We acknowledge every complaint within 48 hours and resolve it within one month." },
]
