# Accounting Exports

RevenueOps exports the entries of what it knows: invoices, credit notes, payments, refunds and the fees of online payments. An accountant imports them into the accounting software.

**An accountant has to validate these rules, and test an import in their own software, before any real use.** Nobody has done it yet.

It is **not** the legal FEC of the company. That file holds its complete accounts for a financial year, in a single journal, and comes from its accounting software ([BOFiP, BOI-CF-IOR-60-40-20](https://bofip.impots.gouv.fr/bofip/9028-PGP.html)). Only the layout is the same, because many tools can read it.

## Entries

| Event | Day | Debit | Credit |
| --- | --- | --- | --- |
| invoice | issue | customers, VAT included | sales, by rate of VAT; collected VAT |
| credit note | issue | sales; collected VAT | customers |
| payment by hand | payment | bank | customers |
| online payment | payment | online payments, less the fee; fee | customers |
| refund, or lost dispute | refund | customers | bank, or online payments |
| canceled payment or refund | cancellation | the reverse | the reverse |
| invoice voided by an older version, without a credit note | void | the reverse | the reverse |

- each entry is balanced. They are sorted by day and numbered from 1 in each file, without a gap: the software gives them its own numbers
- a customer has the auxiliary account `C<id>`, with the name written on the invoice. A customer who changes name or is anonymized does not change the entries
- a cancellation never changes a past day. A payment recorded late with an earlier date does: the page then says that the entries changed since the export
- the customers billed without VAT because they are abroad have their own sales account
- the days are in UTC

## Settings

The accounts and the journal codes are those of the accountant. By default: `411000` customers, `706000` sales (also abroad), `445710` VAT, `512000` bank, `517000` online payments, `627000` fees, journals `VT` and `BQ`.

## Files

`POST /accounting/exports` makes a file of a year at most, and keeps it unchanged with its SHA-256, its totals and its author. Two formats have the same content:

- `FEC`: 18 columns separated by tabs, `YYYYMMDD` days, decimal comma, UTF-8. The columns and their names come from general knowledge of the article A. 47 A-1 of the tax procedures: the official table could not be read while this was written
- `CSV`: for a spreadsheet, with semicolons

`GET /accounting/preview` gives the totals by account before the export.

## Left out, and said on the page

- documents and payments in another currency than the one of the company
- the fee of an online payment, while Stripe has not given it
- the money of the invoices marked as paid by an older version, without a payment

Also left out: a refund that Stripe has not confirmed yet, the transfers from Stripe to the bank, the fees of disputes, and the purchases.

## To confirm with an accountant

- the VAT goes to one account when the invoice is issued. A company that owes the VAT when it is paid may need a waiting account
- the account of the fees, and the VAT on these fees
- a payment is on its day of payment, not on the day the money reaches the bank
- revenue billed in advance is not spread over the months it covers
