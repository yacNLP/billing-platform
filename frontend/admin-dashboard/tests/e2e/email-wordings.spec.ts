import { expect, test } from "@playwright/test";

import { createWorkspace, daysAgo, signIn } from "./workspace";

test("an admin writes the emails, and finds what was sent", async ({
  page,
  request,
}) => {
  const { customer, email, get, create, subscribe, verifyEmail } =
    await createWorkspace(request);
  await verifyEmail();
  await subscribe(daysAgo(3));
  const [invoice] = (await get("/invoices")).data;

  await signIn(page, email, "/settings");
  const card = page.getByRole("region", { name: "Emails to the customers" });
  await card.getByLabel("Language of the emails").selectOption("fr");
  await card
    .getByRole("button", { name: "Edit – Email of an invoice" })
    .click();
  const drawer = page.getByRole("dialog");
  const subject = drawer.getByLabel("Subject");
  const text = drawer.getByLabel("Text", { exact: true });
  await expect(subject).toHaveValue("Facture {{invoiceNumber}}");

  // What was typed stays there when it is refused.
  await subject.fill("Votre facture {{invoiceNumber}}");
  await text.fill("Payez sur evil.com");
  await drawer.getByRole("button", { name: "Save the text" }).click();
  await expect(drawer.getByRole("alert")).toContainText(
    "Links are not allowed",
  );
  await expect(text).toHaveValue("Payez sur evil.com");

  await text.fill("Bonjour ");
  await drawer.getByRole("button", { name: "Name of the customer" }).click();
  await expect(text).toHaveValue("Bonjour {{customerName}}");
  await drawer.getByRole("button", { name: "Preview" }).click();
  const preview = drawer.getByRole("region", { name: "Preview" });
  await expect(
    preview.getByText("Votre facture INV-0000").first(),
  ).toBeVisible();
  await expect(
    preview.frameLocator("iframe").getByText("Bonjour Client Exemple"),
  ).toBeVisible();
  await drawer.getByRole("button", { name: "Save the text" }).click();
  await expect(drawer).toHaveCount(0);
  await expect(card.getByText("Votre facture {{invoiceNumber}}")).toBeVisible();
  await expect(card.getByText("Your text")).toHaveCount(1);

  await create(`/invoices/${invoice.id}/send-email`, {});
  await page.goto(`/customers/${customer.id}`);
  const history = page.getByRole("region", { name: "Emails sent" });
  await expect(
    history.getByText(`Votre facture ${invoice.invoiceNumber}`),
  ).toBeVisible();
  await history.getByRole("link", { name: invoice.invoiceNumber }).click();
  await expect(
    page.getByText(`Votre facture ${invoice.invoiceNumber}`),
  ).toBeVisible();

  await page.goto("/settings");
  await card.getByLabel("Language of the emails").selectOption("fr");
  await card
    .getByRole("button", { name: "Edit – Email of an invoice" })
    .click();
  await drawer
    .getByRole("button", { name: "Go back to the default text" })
    .click();
  await expect(card.getByText("Your text")).toHaveCount(0);
});
