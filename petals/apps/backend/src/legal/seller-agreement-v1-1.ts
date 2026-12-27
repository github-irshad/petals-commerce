/**
 * Seller agreement, version 1.1: the commission is 15% (was 12% in 1.0);
 * nothing else changed (decided 27 Dec 2026). DRAFT for legal review before
 * launch: the commercial terms follow the decisions in docs/PRD.md §5 and
 * docs/lifecycles.md; the legal wording must be checked by a lawyer.
 *
 * Never edit a published version. A change is a new file and a new
 * policy_version row; sellers are asked to accept it again.
 */
export const SELLER_AGREEMENT_V1_1 = {
  type: "seller_agreement" as const,
  version: "1.1",
  effective_from: "2026-12-27T00:00:00.000Z",
  content: `# Seller agreement

Version 1.1 · effective 27 December 2026

This agreement is between Petals Group of Companies ("we", "Selected by Mike") and the business that accepts it in Seller Centre ("you"). It covers selling on the Selected by Mike marketplace.

## 1. What we do and what you do

1.1 We run the marketplace: the website, payments from shoppers, delivery booking through our shipping partners, customer support and the review of sellers and products.

1.2 You sell your own products under their own brand names. You are the seller of record: you pack, hand over for shipping and stand behind each product.

1.3 Every seller and every product is reviewed before going live. We may decline or remove a listing that doesn't meet our standards, the law or this agreement.

## 2. Your account

2.1 The details and documents you give us (GSTIN, PAN, bank account, licences, grievance contact) must be true and kept up to date. We verify them before approval and may check them again at any time.

2.2 You keep your login safe. Actions taken from your account are treated as yours.

2.3 One business, one account. A second account for the same business may be closed.

## 3. Listings and prices

3.1 Listings must be accurate: photos of the real product, correct size, material, ingredients, licence numbers and batch details where the law requires them.

3.2 You set your prices, including GST. A price change of more than 30% from the approved price sends the product back to review.

3.3 Skin care and hair care must carry a valid licence and, where we ask, a lab report.

## 4. Orders and dispatch

4.1 Accept a new order within 2 working hours. Orders not accepted in time are cancelled and refunded, and count against your performance.

4.2 Pack and hand over by the dispatch deadline shown in Seller Centre, worked out from your working days, cut-off time and packing time.

4.3 Cancelling an order you can't fulfil counts against your performance. Repeated cancellations can lead to restrictions.

## 5. Delivery

5.1 Shoppers pay delivery for each package, from our delivery rates by weight and zone. You declare the right weight and box size; a wrong declaration that raises the courier's cost may be charged back to you.

## 6. Fees

6.1 For each delivered and kept item we charge a commission of 15% of the item price and a fixed fee of ₹20 per package, plus GST on these fees at the applicable rate (18% today). Rates are set per category and may differ in future versions of this agreement.

6.2 Fees are deducted from your payout once the return window for the order has closed.

6.3 The fees and rules that apply to an order are the ones in force when the order was placed. A change to fees or rules applies only to orders placed after it takes effect.

6.4 We issue a monthly tax invoice for our fees. Corrections are made by credit note.

## 7. Payouts and tax

7.1 We pay you on a 7-day cycle for orders whose return window has closed, to the verified bank account in your name or your business's name.

7.2 As the e-commerce operator we collect TCS under GST (0.5% today) and file the returns the law requires. Your sales and the TCS collected are shown in Seller Centre.

7.3 We may hold or set off amounts you owe us (for example charge-backs, claims found invalid, or shipping you must pay under section 8) against your payouts.

## 8. Cancellations and returns

8.1 Each product shows its own return window: the brand default (3 days from delivery today) unless the product is stricter or not returnable.

8.2 Shipping costs on incomplete orders follow the rules published in Seller Centre. In short: you pay shipping both ways for returns caused by you (wrong, damaged or expired items) and return shipping for returns at the shopper's choice and for cancellations after dispatch; we bear the cost of shopper refusals of cash on delivery, fraud and courier failures for now.

## 9. Claims on returns

9.1 If a returned item comes back wrong, used or damaged, inspect it within 48 hours of receiving it and raise a claim in Seller Centre within 7 days, with the evidence asked for (photos of the sealed package and contents, and an unboxing video above the value threshold).

9.2 We decide within 5 working days. Valid claims are paid under the tolerance rule published in Seller Centre. You may appeal once.

## 10. Standards and performance

10.1 We measure late dispatch, cancellations, valid tracking and order defects. Falling below the published targets can lead to a warning, then restrictions, then a pause on selling. You can appeal each step.

10.2 We may suspend an account straight away for fraud, counterfeit goods, unsafe products, misuse of shopper data or a serious breach of the law or this agreement.

## 11. Shopper data

11.1 You use shoppers' names, addresses and phone numbers only to fulfil their orders and keep them confidential and secure. You don't contact shoppers for marketing.

## 12. Grievances

12.1 Your grievance contact must answer shopper complaints within the times the Consumer Protection (E-Commerce) Rules set. Our grievance officer is named on the site.

## 13. Liability

13.1 You are responsible for your products: their safety, quality, labels, licences and any claim that they infringe someone else's rights. You will make good any loss we suffer because of them.

13.2 Neither side is liable for indirect losses. Our total liability to you is limited to the fees you paid us in the 3 months before the claim.

## 14. Changes and ending the agreement

14.1 We may publish a new version of this agreement. We tell you in Seller Centre and by email, and you accept it to keep selling. Orders placed before a new version follow the version in force when they were placed.

14.2 Either side may end this agreement with 30 days' notice. Open orders, returns, claims and payouts are completed under this agreement.

## 15. Law and disputes

15.1 This agreement is governed by the laws of India. Disputes are first raised with us in writing; if not settled within 30 days, the courts in Kerala have jurisdiction.

By ticking "I agree" and typing your name in Seller Centre you accept this agreement on behalf of your business, and confirm you are authorised to do so.
`,
}
