# Import, Exports And Personal Data

Everything here is for the admins of a company, except the export of one's own account.

## Importing customers

`POST /customers/import?dryRun=true|false`, with a CSV file of 1 MB and 5,000 customers at most in the field `file`.

- the separator (`;`, `,` or a tab) and the encoding (UTF-8, or the Windows-1252 of a French Excel) are recognized
- the first line names the columns, in French or in English. `name` and `email` are required. The others are the SIREN, the VAT number, the address, the postal code, the city, the country, the VAT treatment and the language. The unknown ones are listed in the answer and ignored
- a line follows the rules of a customer created by hand. A wrong one is reported with its number, and does not prevent the others
- a customer whose email is already there is left as it is. The same file can be imported again once corrected

`dryRun=true` gives the same report without writing anything: the dashboard shows it before the import.

## Exports

| Route | Content |
|---|---|
| `GET /exports/customers` | the customers, in CSV |
| `GET /exports/invoices` | the invoices, in CSV, with the filters of the list and `from` / `to` (day of issue) |
| `GET /exports/payments` | the payments, in CSV, with the filters of the list and `from` / `to` (day of payment) |
| `GET /exports/workspace` | a ZIP of all the data: tables in JSON, the three CSV files, the PDF of each invoice and credit note, and the electronic files that were sent. 10 a day at most |

The CSV files follow the language of the user: in French, a semicolon and a decimal comma, which Excel expects. A text that starts like a formula is neutralized. The files are read from the database while they are downloaded, so their size is not limited by the memory. Each export is in the audit log.

These are files for a person. For the accountant, see [accounting.md](accounting.md).

## Personal data

- `GET /customers/:id/personal-data` gathers what is known about a customer, to hand over to them, the emails and the sessions of the portal included
- `POST /customers/:id/anonymize` erases their name, email, address and identifiers from the customer, the audit log and the sent emails, and ends their access to the portal. It cannot be undone, so the email has to be typed again. It is refused while a subscription is live or while there is something to pay or to give back
- `GET /account/personal-data` gives a user what is stored about them

The issued invoices and credit notes, and their PDF, keep the identity they were issued with: they are accounting documents, which a company has to store unchanged. So do the accounting entries and their exported files. The audit log keeps the email of a deleted member as the author of what they did. Backups keep the erased data until they expire. The free texts (reasons, notes, references of payments) are not searched for names.

The company decides how long it keeps its data and answers its customers: these functions help it to, and do not make it compliant by themselves. The retention periods and the processing agreement have to be validated by a professional before real use.

## Closing a workspace

`POST /workspace/close`, with the password of the admin and the name of the company. All the sessions end, nobody can sign in, the invitations are canceled, and the jobs skip the company: nothing is billed nor sent any more. **Nothing is deleted.**

There is no route to open it again yet. An operator does it in the database:

```sql
UPDATE "Tenant" SET "closedAt" = NULL WHERE "id" = <id>;
```

Deleting the data for good is not automated: it needs a retention policy first.
