/*
 * Starter help for Seller Centre (board #112). Seeded once by the
 * sbm-seller-help migration script; after that the admin edits the text in
 * Help texts (/app/help). Rates and rules here were checked in December
 * 2026; the admin updates them when they change.
 */

export type HelpSeed = { kind: "tip"; key: string; title: string; body: string } | { kind: "faq"; pages: string[]; title: string; body: string }

export const SELLER_HELP: HelpSeed[] = [
  // "?" tips
  { kind: "tip", key: "hsn", title: "HSN code", body: "The Harmonised System code for the product type, e.g. 6211 for kurtas and similar garments. It sets the GST rate on the invoice. Use 4 digits at least; your accountant or the GST portal's HSN search can confirm it." },
  { kind: "tip", key: "gst", title: "GST on your sales", body: "Each order's invoice shows GST at the rate for the product's HSN code and price. GST is included in the price shoppers see." },
  { kind: "tip", key: "tcs", title: "TCS (tax collected at source)", body: "By law, Selected by Mike keeps 0.5% GST TCS on your taxable sales (0.25% CGST + 0.25% SGST, or 0.5% IGST) and deposits it against your GSTIN. You claim it back in your GST return. Income-tax TDS of 0.1% (section 194-O) is also deducted. Both show on each payout statement." },
  { kind: "tip", key: "rto", title: "RTO (return to origin)", body: "When the courier can't deliver an order (refused, wrong address, not reachable), it comes back to your pickup address. Check the package when it arrives and report any damage within 48 hours." },
  { kind: "tip", key: "mrp", title: "MRP", body: "The maximum retail price printed on the pack, including all taxes. The selling price can be lower but never higher. Required by the Legal Metrology rules." },
  { kind: "tip", key: "net_quantity", title: "Net quantity", body: "How much is in the pack, as printed on the label: e.g. 30 ml, 200 g, 1 piece or 1 pair. Shoppers see it on the product page." },
  { kind: "tip", key: "nabl", title: "NABL certificate number", body: "The accreditation number of the lab that tested the product, from the lab's NABL certificate (e.g. TC-5678). Skin and hair care need a report from a NABL-accredited lab." },
  { kind: "tip", key: "batch", title: "Batch number", body: "The batch or lot number printed on the pack. Stock is counted per batch for skin and hair care so the earliest expiry ships first." },
  { kind: "tip", key: "fee", title: "Fees and what you get", body: "For each sale we keep a commission on the item price and one fixed fee per order, plus 18% GST on those fees. The rates are in your seller agreement, and each order shows the ones it was sold under. 'You get' is the price minus these for one item sold on its own, before TCS and TDS." },
  { kind: "tip", key: "pick_note", title: "Why Mike might pick it", body: "One line, up to 70 characters, on what makes this product special. Mike writes the final note shoppers see." },
  { kind: "tip", key: "return_window", title: "Return window", body: "Shoppers can ask to return an item within the shop's return window after delivery. Items that can't be returned for hygiene reasons are marked on the product page." },

  // FAQs by page
  { kind: "faq", pages: ["products", "add-product"], title: "Why isn't my product live yet?", body: "Every product is checked by Mike before shoppers can see it. Sent products wait in review; you'll see 'Sent back' with the reason if something needs fixing." },
  { kind: "faq", pages: ["add-product"], title: "Which photos work best?", body: "Five photos: front, back, side, a close-up and one on a model or in use. Plain warm-grey backdrop, portrait (4:5). JPG, PNG or WebP up to 10 MB each." },
  { kind: "faq", pages: ["add-product", "products"], title: "What are the legal details on the label?", body: "India's Legal Metrology rules need these on every product page: generic name, manufacturer (and packer or importer), country of origin, net quantity, MRP and customer care contact. Fill them in once per product." },
  { kind: "faq", pages: ["add-product"], title: "Can I change the price after the product is live?", body: "Yes. A price change over 30% sends the product back to review; smaller changes go live straight away. A sale price can't go above the MRP." },
  { kind: "faq", pages: ["bulk-upload"], title: "How do I fill in the bulk upload file?", body: "Download the template for the category, add one row per size or colour, and give rows of the same product the same product_ref. Product details go on the first row only. Save as CSV and upload it." },
  { kind: "faq", pages: ["bulk-upload"], title: "Some rows were skipped. What now?", body: "The table shows each row's problem. Fix those rows in your file, remove the rows that were already imported, and upload it again." },
  { kind: "faq", pages: ["bulk-upload", "products"], title: "Where are the products I imported?", body: "They are drafts in Products. Add photos to each (and batches or the lab report for skin and hair care), then send them for review." },
  { kind: "faq", pages: ["batches"], title: "Why is a batch 'off sale'?", body: "Batches with less than the category's minimum shelf life left (6 months for skin and hair care) are held back so shoppers always get fresh stock. Expired or recalled batches are never sold." },
  { kind: "faq", pages: ["batches"], title: "Which batch ships first?", body: "The one that expires first (first expiry, first out). The batches page marks it 'Ships next'." },
  { kind: "faq", pages: ["dashboard", "products"], title: "How are fees worked out?", body: "A commission on each item and one fixed fee per order, with 18% GST on the fees. The rates are in your seller agreement. The product list shows 'You get' for each product, and each order shows every fee. If you ship an order yourself, you also keep the delivery charge the shopper paid." },
  { kind: "faq", pages: ["dashboard"], title: "When do I get paid?", body: "After the return window for an order closes, its amount goes into your next payout, minus fees, TCS and TDS. Payouts and statements will show in Payouts once orders start." },
]
