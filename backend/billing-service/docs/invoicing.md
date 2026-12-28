# Invoicing, VAT And Credit Notes

What the invoicing does, the tax assumptions behind it, and what a professional still has to validate.

> The rules below were read in public sources, on 2026-12-27. **No accountant or lawyer validated them.** Have the points of [To Validate](#to-validate-before-real-use) checked before a real company bills with RevenueOps.

## Choosing A VAT Regime

A company starts without a regime, and issues no invoice before it chose one: see [Mandatory Details](#mandatory-details).

| Regime | Effect |
| --- | --- |
| `STANDARD` | Needs a VAT number. The prices of the plans become amounts **without** VAT, and the VAT is added to the next invoices |
| `EXEMPT` | Small business exemption: no VAT, and the mention of article 293 B |

It can be changed, not removed. Invoices already issued do not change.

The customer decides too, with `vatTreatment`: `DOMESTIC` has the VAT of the company, `REVERSE_CHARGE` (needs a VAT number of another EU country) and `OUTSIDE_EU` have none, with the matching mention.

## One-Off Invoices

For a website, an installation or an intervention: an invoice with a customer and lines, without a subscription (`subscriptionId` is null). It goes through `issueInvoice()` like the others: same sequence, same VAT, same frozen PDF, credit notes, payments, refunds, reminders, portal, exports and electronic format. Its period is the time of the service, which the PDF prints as the date of the service.

- It starts as a **draft** (`InvoiceDraft`): no number, no legal value, changed and deleted freely. Its PDF is marked as provisional on each page.
- Issuing deletes the draft in the same transaction. Several clicks issue one invoice, and a refusal keeps the draft as typed.
- `version` protects a draft from two people who change it at the same time (`409`).
- `terms` are printed on this invoice only (payment terms, number of an order), and frozen with it.
- It is in the revenue and in the receivables, **never in the MRR or the ARR**, which only read the subscriptions. When it is late, no subscription becomes past due.
- A deposit is recorded as a partial payment of the invoice. A separate deposit invoice (`facture d'acompte`), then a balance invoice that deducts it, is not covered. An accountant has to say whether one is needed: a deposit received before the invoice can make the VAT due.

## Bank Details

The IBAN and the BIC of the settings are printed on each new invoice with its number as the reference to give, written in its electronic file, and shown to the customer in the portal when the invoice cannot be paid online. They are part of the frozen data: a new IBAN changes the next invoices only. The key of the IBAN is checked, not its owner.

## Mandatory Details

No invoice is issued while a mandatory detail is missing. `issueInvoice()` is the only way to issue one, manual or automatic, and checks them before it takes a number: a refusal writes nothing, creates no subscription, and leaves the sequence without a gap.

| Who | Asked for |
| --- | --- |
| Company | Name, legal form, SIREN, address, postal code (France), city, country, VAT regime |
| Company with a share capital (SAS, SARL, SA...) | The share capital |
| Company with the `STANDARD` regime | Its VAT number. A company exempted by article 293 B has none to give |
| Customer | Name, address, postal code (France), city, country |
| Customer with the reverse charge | Their VAT number |
| Operation | Lines with a description, a quantity, a price and, with the VAT, a rate; dates in the order of the numbers |

- The answer is a `422` with the list (`missing.seller`, `missing.customer`). `GET /invoices/requirements?customerId=` gives it beforehand: the forms show it with links to complete, in another tab, and keep what was typed.
- **A blocked renewal waits**: the subscription does not move, the job goes on with the others, and the action center shows one action for the company or for each customer, 7 days ahead. The next run bills it once completed; several missed periods still ask for a confirmed catch-up.
- An invoice already issued is not checked again: it can be paid, credited, sent and downloaded.
- The sample data does not go through this: its invoices are numbered `DEMO-` and each page of their PDF is marked as a specimen.

Not blocking, on purpose:

- **The SIREN of the customer.** It becomes mandatory on the invoices of small and medium companies on 2027-09-01, and a private person or an association can have none. The electronic invoice asks for it.
- **The city of the register (RCS).** Craftsmen and liberal professions have none.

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

## Numbering

Without a choice, the numbers are `INV-<company>-000001` and `CN-<company>-000001`. A company can choose, for its invoices and for its credit notes separately, in the settings:

| Choice | Rule |
| --- | --- |
| Prefix | 1 to 15 capital letters, digits, `-` or `/`. At least one letter, no digit at the end, no year typed by hand. `DEMO-` is reserved for the sample data |
| Year | Optional, `FA-2026-0001`. It is the year of the date of issue, in UTC as on the document. The numbers start again at 1 each year **only** with it |
| Digits | 3 to 9. A longer number is written in full |
| Next number | More than 1 to follow another software |

What keeps the numbers unique, continuous and in the order of the dates:

- The numbers are given under the lock of the company, in the transaction of the document. A refused or canceled document takes none.
- A series never goes back, in its number or its year: PostgreSQL refuses it too. A document dated before the last one of its series, or before its year, is refused (`409`).
- A series that numbered a document keeps its format. It can only be **replaced** by a distinct one: another prefix, which no invoice nor credit note of the company uses, separators aside (`FA-` and `FA/` are the same). Once a year at most for each kind of document, with a reason.
- A series that numbered nothing yet can be corrected freely.
- The two kinds of documents never share a prefix.
- The documents already issued do not change.
- Each choice is previewed, confirmed, kept in the history, and written in the audit logs with the format before and after.

Numbers have 29 characters at most, as the electronic invoices accept 35. The dot is refused for the same reason. In file names, a slash becomes `_`.

An older version of RevenueOps does not know these series: after a rollback, it goes on with `INV-<company>-...`. The numbers stay unique, and the chosen series resumes with the current version, but the accountant must be told of the extra series.

The tax rules (BOFiP, BOI-TVA-DECLA-30-20-20-10) ask for a unique number in a chronological and continuous sequence, accept distinct series when the activity justifies them, and ask that two invoices of the same year never bear the same number.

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
| Mentions of an invoice | [service-public.gouv.fr, F31808](https://entreprendre.service-public.gouv.fr/vosdroits/F31808), checked by them on 2026-08-11; economie.gouv.fr, "Mentions obligatoires d'une facture" |
| Articles of the CGI quoted on an invoice after 2027-01-01 | [BOFiP, BOI-RES-TVA-000253](https://bofip.impots.gouv.fr/bofip/14901-PGP.html/identifiant=BOI-RES-TVA-000253-20261007): the VAT moves to the CIBS, and the references to the CGI stay accepted until 2028-06-30 |
| Continuous numbers, rate for each line, totals for each rate | BOFiP, BOI-TVA-DECLA-30-20-20-10 |
| Corrective invoices, which refer to the original | BOFiP, BOI-TVA-DECLA-30-20-20-20 and 30; CGI, article 289 I-5 |
| Electronic invoicing | impots.gouv.fr: every company receives since 2026-09-01, small and medium ones issue by 2027-09-01 |

## Ready For Electronic Invoicing

The data asked by the reform is stored in fields, not only printed: SIREN of the customer, category of the operation, VAT on debits, address, rate of each line. A PDF is not an electronic invoice: the file that the reform asks for, and its exchange with an approved platform, are in [e-invoicing.md](e-invoicing.md).

## To Validate Before Real Use

With an accountant:

1. Rounding on the total of each rate. No BOFiP rule was found that requires or forbids it.
2. A separate sequence for the credit notes. No rule was found on this point either.
   The same goes for the numbers of the companies that change their series in the middle of a year, or that follow those of another software: the justification is theirs, and RevenueOps cannot check the numbers given elsewhere.
3. The French wording of the exemption, the reverse charge, the sales outside the EU, and the late payment penalties.
4. The VAT on debits: the mention is printed, but the date when the VAT is due is not computed.
5. The treatment of a payment canceled after a VAT return.
6. How long the documents are kept, and where. There is no certified archive.
7. The list of the mandatory details above, for each legal form (capital, sole trader, liberal profession, company being created without a SIREN yet).
8. The new article to quote instead of 293 B, before 2028-06-30.
9. Whether the law on cash register software (`logiciel de caisse`) applies: it targets sales to consumers.
