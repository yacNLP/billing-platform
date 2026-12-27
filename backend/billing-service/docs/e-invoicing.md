# Electronic Invoicing

The French reform asks companies to exchange their invoices through approved platforms: every company receives them since 2026-09-01, and small and medium ones issue them from 2027-09-01. RevenueOps is **not** such a platform. It writes the file, gives it to the platform where the company has an account, and follows what becomes of it.

**State of the verification.** The files pass the official rules published by the FNFE-MPE (version 1.4.0.04 of 2026-09-04: XSD, EN 16931 and French rules). The exchanges were only tested against a simulator (`test/utils/e-invoicing-simulator.ts`), written from the standard. **No approved platform was ever connected.** Do the [checks with a platform](#checks-with-a-platform) before any use, and have an accountant confirm the choices below. Nothing here makes a company compliant by itself.

## The Platform Is Not Chosen Yet

The connector speaks the standard API AFNOR XP Z12-013 ("Flow Service" 1.4), so that changing platform changes the settings, not the code. What was found in December 2026, on the websites of the vendors or of others, and not verified:

| Platform  | Standard API            | Test environment                    | Price                                                       |
| --------- | ----------------------- | ----------------------------------- | ----------------------------------------------------------- |
| SUPER PDP | yes, says a third party | free, with two fictitious companies | public: about 0.01 € for each invoice, 10 € a year at least |
| Iopole    | own API                 | free                                | on quote                                                    |
| B2Brouter | own API                 | with a test key                     | on quote                                                    |

A platform with its own API would need another client than `platform-client.service.ts`, and nothing else. Before choosing: check that the platform is on the list of the tax office (impots.gouv.fr), that it accepts several companies through one software, and read its contract and its processing agreement.

## Settings Of The Server

| Variable                       |                                                               |
| ------------------------------ | ------------------------------------------------------------- |
| `EINVOICING_API_URL`           | base address of the Flow Service, without `/v1`. Empty: off   |
| `EINVOICING_TOKEN_URL`         | OAuth 2 address, client credentials                           |
| `EINVOICING_PLATFORM_NAME`     | shown to the companies                                        |
| `EINVOICING_SECRET_KEY`        | 32 bytes in base64. Encrypts the credentials of the companies |
| `EINVOICING_LIVE_MODE_ENABLED` | `false` with a test environment: the screens say so           |

A company never gives an address, only its credentials. When `EINVOICING_SECRET_KEY` changes, each company has to give its secret again.

Without these settings, the settings page still tells a company what its invoices will need, and each invoice can be downloaded as XML.

## What Is Sent

- a UN/CEFACT CII file, EN 16931 profile, with the French rules of XP Z12-012. The PDF stays the readable version. Factur-X, which puts one in the other, is a possible improvement
- written from the frozen data of the invoice (see [invoicing.md](invoicing.md)), so it always says the same as the PDF
- kept as it was sent. It is in the archive of the company
- the electronic address of a French company is its SIREN, or a longer one starting with it

An invoice stays aside, and says why, when it lacks a SIREN, an address, a VAT regime or a VAT number, when it is not in euros, when a line costs nothing, or when it mixes goods and services for a customer abroad. What is frozen cannot be completed: it takes a credit note and a new invoice.

An invoice to a company abroad is sent with the rule `B2BInt`: the platform only declares it. Sales to consumers are not handled, nor the invoices that a company **receives** from its suppliers: it reads them at its platform.

| Case               | VAT category | Reason               |
| ------------------ | ------------ | -------------------- |
| France, with VAT   | S            |                      |
| Exempt (293 B)     | E            | `VATEX-FR-FRANCHISE` |
| Services to the EU | AE           | `VATEX-EU-AE`        |
| Goods to the EU    | K            | `VATEX-EU-IC`        |
| Outside the EU     | G            | `VATEX-EU-G`         |

## When

The job `exchange-e-invoices` first reads the statuses, then sends. An admin can also do it from the settings, or send one document from its page. By default nothing is sent alone: the company turns it on, and only the documents issued afterwards go by themselves. The job goes on when the plan of a company at RevenueOps has ended, because the law still asks for these documents.

A credit note waits until the platform has the invoice. An invoice voided before it was sent is not sent alone, nor its credit note.

**Once.** A file has an identifier that RevenueOps chooses. When an answer is lost, it is looked for at the platform before being sent again. A platform that is down is asked again after 5 minutes, 30 minutes, 2 hours, then 12 hours. A file that the platform refuses is not sent again until somebody asks.

## Statuses

Those of the reform, with the reasons given by the platform or by the customer. They are added to a history, never changed.

- **refused (210), rejected (213), not receivable (501)**: the invoice is worth nothing. The action center asks for a full credit note, which stays inside the company, and for a new invoice
- **partly approved (206), disputed (207), on hold (208)**: the customer waits for an answer, also in the action center
- the others are only shown

A second copy rejected as a duplicate does not cancel the first one.

## Payments

For services, the VAT is due when the customer pays, unless the company chose the debits. The platform is then told of each payment and refund (status 212), once, with its date and its amount for each VAT rate. A payment canceled after it was told is told again with a negative amount; one canceled before is not told.

A partial payment is split between the rates in proportion of the invoice. **To be confirmed by an accountant**, with the date to use for a bank transfer or a card.

## Try It Without A Platform

```bash
npm run e-invoicing:simulator
```

It prints nothing real. The settings to use, and how to refuse an invoice by hand, are in `test/utils/run-e-invoicing-simulator.ts`.

## Checking The Files

`npm run e-invoicing:samples -- <directory>` writes one file for each case. Download the XSD and the Schematron of the FNFE-MPE (fnfe-mpe.org, "Ressources"), then check each file with them: `xmllint --schema` for the first ones, and an XSLT 2 processor such as Saxon-HE for the others. No `failed-assert` must come out. Do it again after a change of the files or of the rules: a version 1.5 is announced for January 2027.

## Checks With A Platform

1. Open a test account, with two fictitious companies, and set the variables above.
2. Connect a company, send an invoice, and see it at the other company.
3. Refuse it with a reason: RevenueOps shows it, and asks for a credit note.
4. Send one that the platform must reject, such as an unknown SIREN.
5. Send an invoice and its partial credit note.
6. Record a payment, then cancel it: both are accepted by the platform.
7. Send an invoice to a company abroad: the electronic address is the email of the customer, which the platform has to confirm.
8. Compare the identifiers and the statuses with the website of the platform.
