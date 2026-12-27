import { expect, type Page, test } from "@playwright/test";

import { createWorkspace, daysAgo, signIn } from "./workspace";

/** Against the simulator of the API tests, which is not Stripe. */
async function connectStripe(page: Page, email: string) {
  await signIn(page, email, "/settings");
  await page.getByRole("button", { name: "Connect Stripe" }).click();
  await page.getByRole("link", { name: "Complete the account" }).click();
  await expect(
    page.getByText("Your customers can pay online, and Stripe pays"),
  ).toBeVisible();
}

async function openPaymentPage(page: Page, invoiceId: number) {
  await page.goto(`/invoices/${invoiceId}`);
  await page.getByRole("button", { name: "Copy the payment link" }).click();
  const url = await page
    .getByRole("textbox", { name: "Payment link" })
    .inputValue();
  await page.goto(url);
  return url;
}

test("a customer pays online, accepts the next payments, and is refunded", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const { customer, email, get, patch, subscribe } =
    await createWorkspace(request);
  await patch(`/customers/${customer.id}`, { locale: "en" });
  const { id } = await subscribe(daysAgo(3));
  const { data } = await get(`/invoices?subscriptionId=${id}`);
  const [invoice] = data;
  await connectStripe(page, email);
  await openPaymentPage(page, invoice.id);

  await page.getByRole("checkbox", { name: /automatically/ }).check();
  await page.getByRole("button", { name: /^Pay .*10/ }).click();
  await page.getByRole("link", { name: "Pay by card" }).click();
  await expect(page.getByText("This invoice is paid.")).toBeVisible();
  await expect(page.getByText("automatically with visa 4242")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay / })).toBeHidden();

  await page.goto(`/customers/${customer.id}`);
  await expect(page.getByText(/Accepted on .+ with visa 4242/)).toBeVisible();

  await page.goto(`/invoices/${invoice.id}`);
  await expect(
    page.getByText(/Paid online with Stripe · .+ fees/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Cancel the payment/ }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Create credit note" }).click();
  await page.getByLabel("Reason").fill("Service not provided");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create credit note" })
    .click();
  await page.getByRole("button", { name: /Refund the payment/ }).click();
  await page.getByLabel("Reason").fill("Service not provided");
  await page.getByRole("button", { name: "Send the money back" }).click();
  await expect(page.getByText("Refund sent.")).toBeVisible();
  await expect(page.getByText(/Sent by Stripe/)).toBeVisible();
});

test("a customer goes back, meets a refused card, then pays by debit", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const { customer, email, get, patch, subscribe } =
    await createWorkspace(request);
  await patch(`/customers/${customer.id}`, { locale: "en" });
  const { id } = await subscribe(daysAgo(3));
  const { data } = await get(`/invoices?subscriptionId=${id}`);
  await connectStripe(page, email);
  await openPaymentPage(page, data[0].id);
  const pay = page.getByRole("button", { name: /^Pay .*10/ });

  await pay.click();
  await page.getByRole("link", { name: "Go back" }).click();
  await pay.click();
  await page.getByRole("link", { name: "Pay with a refused card" }).click();
  await page.getByRole("link", { name: "Pay by SEPA debit" }).click();
  await expect(page.getByText("Your payment is on its way.")).toBeVisible();
  await expect(pay).toBeHidden();

  await page.goto(`/invoices/${data[0].id}`);
  await expect(page.getByText("The customer has paid.")).toBeVisible();
});

test("a link that was replaced says what to do", async ({ page, request }) => {
  const { email, get, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(daysAgo(3));
  const { data } = await get(`/invoices?subscriptionId=${id}`);
  await connectStripe(page, email);
  const url = await openPaymentPage(page, data[0].id);
  // In the language of the customer, not in the one of this browser.
  await expect(page.getByRole("heading", { name: /^Facture/ })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await page.goto(`/invoices/${data[0].id}`);
  await page.getByRole("button", { name: "Replace the link" }).click();
  await page.getByRole("button", { name: "Replace the link" }).click();
  await expect(
    page.getByRole("textbox", { name: "Payment link" }),
  ).not.toHaveValue(url);

  await page.goto(url);
  await expect(page.getByText("This link does not work")).toBeVisible();
  await page.goto("/pay");
  await expect(page.getByText("This link does not work")).toBeVisible();
});

test("an admin disconnects Stripe", async ({ page, request }) => {
  const { email } = await createWorkspace(request);
  await connectStripe(page, email);
  await page.getByRole("button", { exact: true, name: "Disconnect" }).click();
  await page.getByRole("button", { name: "Disconnect Stripe" }).click();

  await expect(page.getByText("Not connected")).toBeVisible();
});
