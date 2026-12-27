# Invoicing, VAT And Credit Notes

What the invoicing does, the tax assumptions behind it, and what a professional still has to validate.

> The rules below were read in public sources, on 2026-12-27. **No accountant or lawyer validated them.** Have the points of [To Validate](#to-validate-before-real-use) checked before a real company bills with RevenueOps.

## Choosing A VAT Regime

A company starts without a regime: its invoices do not mention the VAT, as before. It chooses one in its settings, once its SIREN and address are there.

| Regime | Effect |
| --- | --- |
| `STANDARD` | Needs a VAT number. The prices of the plans become amounts **without** VAT, and the VAT is added to the next invoices |
| `EXEMPT` | Small business exemption: no VAT, and the mention of article 293 B |

It can be changed, not removed. Invoices already issued do not change.

The customer decides too, with `vatTreatment`: `DOMESTIC` has the VAT of the company, `REVERSE_CHARGE` (needs a VAT number of another EU country) and `OUTSIDE_EU` have none, with the matching mention.

## Bank Details

The IBAN and the BIC of the settings are printed on each new invoice with its number as the reference to give, written in its electronic file, and shown to the customer in the portal when the invoice cannot be paid online. They are part of the frozen data: a new IBAN changes the next invoices only. The key of the IBAN is checked, not its owner.

A company that has not chosen its VAT regime can still issue invoices. The forms that issue one warn that it will have neither SIREN nor VAT.

## Look Of The Documents

In the settings, "Look of the invoices": a logo, a color for the titles, the payment conditions and additional mentions. The footer, the bank details and the late payment terms stay with the other settings.

- **Nothing issued changes.** The invoice freezes the color, the texts and the id of its logo. The picture of a logo is never modified, by a trigger of PostgreSQL, and is kept as long as an invoice or a credit note names it. A credit note looks like the invoice that it corrects. Documents issued before this feature keep their previous look.
- **The logo is a file, never an address.** Only a PNG or a JPEG, up to 512 KB and between 16 and 2000 pixels a side, recognized by its content. It is written again with its picture only, without comments, GPS position nor data hidden after it. SVG is refused: it can hold a script. The old `logoUrl` of the settings is ignored.
- **The color must be readable on white paper**: a contrast of 4.5 at least, like the WCAG for a text.
- **The texts add to the legal mentions, and replace none.** When the company writes its own late payment terms and they do not mention the 40 EUR, the fixed recovery charge is printed after them. The additional mentions and the payment conditions are in the electronic invoice too.
- **The preview** is a PDF of example with the current settings, marked as provisional on each page. It takes no number and is not stored.

What a company writes there is under its responsibility. An accountant should confirm that its own late payment terms still say the rate of the penalties and the discount for early payment.

## Computing

- Amounts are integers, in the smallest unit of the currency. Rates are in basis points: 2000 is 20%.
- The VAT is computed **once for each rate, on the sum of its lines**, rounded half up. Rounding each line would make the total drift.
- A line costs `quantity * unitAmount - discountAmount`, before the VAT.
- Several partial credit notes are computed by difference with the total credited so far. They always add up to exactly the invoice.

## An Issued Invoice Never Changes

The invoice keeps a copy of the seller, the buyer and the mentions of that day (`snapshot`). PostgreSQL triggers refuse to change it, its lines, its credit notes, and the stored PDF.

- **Wrong invoice**: full credit note, then a new invoice for the same period.
- **Discount afterwards, or a part not due**: partial credit note.
- **Change of plan or quantity during the period**: another invoice, or a credit note, for the days that are left. See [billing-lifecycle.md](billing-lifecycle.md#12-change-of-plan-quantity-and-discounts).
- `void` is a full credit note, for an invoice on which nothing was paid.

Credit notes have their own sequence without a gap, and mention the invoice that they correct.

The PDF is made at its first download or email, from the frozen data, then stored in the database with its SHA-256. Invoices older than the snapshot are rendered from the current settings, and are not stored.

## Money

`balance = amountDue - amountCredited - amountPaid`

Positive, it is due. Negative, it is to give back: the action center shows it until a refund is recorded. RevenueOps moves no money: a refund records a transfer made elsewhere. Payments and refunds are canceled with a reason, never deleted.

## Limits

- Fonts cover the Latin, Greek and Cyrillic alphabets, not Chinese nor Arabic.
- Dates are in UTC, so an invoice issued just after midnight in Paris carries the previous day.
- Whole quantities only, one discount amount for each line, no delivery address, one VAT rate for the subscriptions of a company.
- Sales to consumers, deposits, self-billing and the margin scheme are not covered.
- A SIREN and the format of a VAT number are checked, not their existence (INSEE, VIES).

## Sources

| Topic | Source |
| --- | --- |
| Mentions of an invoice | economie.gouv.fr, "Mentions obligatoires d'une facture" |
| Continuous numbers, rate for each line, totals for each rate | BOFiP, BOI-TVA-DECLA-30-20-20-10 |
| Corrective invoices, which refer to the original | BOFiP, BOI-TVA-DECLA-30-20-20-20 and 30; CGI, article 289 I-5 |
| Electronic invoicing | impots.gouv.fr: every company receives since 2026-09-01, small and medium ones issue by 2027-09-01 |

## Ready For Electronic Invoicing

The data asked by the reform is stored in fields, not only printed: SIREN of the customer, category of the operation, VAT on debits, address, rate of each line. A PDF is not an electronic invoice: the file that the reform asks for, and its exchange with an approved platform, are in [e-invoicing.md](e-invoicing.md).

## To Validate Before Real Use

With an accountant:

1. Rounding on the total of each rate. No BOFiP rule was found that requires or forbids it.
2. A separate sequence for the credit notes. No rule was found on this point either.
3. The French wording of the exemption, the reverse charge, the sales outside the EU, and the late payment penalties.
4. The VAT on debits: the mention is printed, but the date when the VAT is due is not computed.
5. The treatment of a payment canceled after a VAT return.
6. How long the documents are kept, and where. There is no certified archive.
7. Whether the law on cash register software (`logiciel de caisse`) applies: it targets sales to consumers.
