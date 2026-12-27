import { expect, type Page, test } from "@playwright/test";

import { createWorkspace, daysAgo, signIn } from "./workspace";

/** Against the simulator of the API tests, which is not a platform. */
const SIMULATOR = "http://127.0.0.1:12113";

async function connect(page: Page) {
  await page.getByRole("button", { name: "Connect Simulator" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("API identifier (client ID)").fill("client-id");
  await dialog.getByLabel("API secret (client secret)").fill("wrong");
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "The e-invoicing platform refused these credentials",
  );
  await dialog.getByLabel("API secret (client secret)").fill("client-secret");
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText("Sent by hand, from the page")).toBeVisible();
}

test("a company connects, sends an invoice, and learns that it is refused", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const { customer, email, get, patch, put, subscribe } = await createWorkspace(
    request,
    "en",
    "Seller",
    false,
  );
  await signIn(page, email, "/settings");
  const card = page.getByRole("region", { name: "Electronic invoicing" });
  await expect(card).toContainText("the SIREN of your company");
  await expect(card).toContainText("Test mode: nothing is officially issued");

  await put("/tenant-settings", {
    companyName: "Seller",
    billingEmail: "billing@example.com",
    addressLine1: "12 rue de l’Église",
    postalCode: "25000",
    city: "Besançon",
    country: "FR",
    defaultCurrency: "EUR",
    paymentTerms: 30,
    siren: "303265045",
    vatNumber: "FR40303265045",
    vatRegime: "STANDARD",
    legalForm: "SAS",
    shareCapital: "1 000 €",
  });
  await patch(`/customers/${customer.id}`, {
    siren: "732829320",
    addressLine1: "1 place Bellecour",
    postalCode: "69002",
    city: "Lyon",
    country: "FR",
  });
  await page.reload();
  await expect(card).not.toContainText("Your settings lack:");
  await connect(page);

  const { id } = await subscribe(daysAgo(3));
  const { data } = await get(`/invoices?subscriptionId=${id}`);
  const [invoice] = data;
  await page.goto(`/invoices/${invoice.id}`);
  const section = page.getByRole("region", { name: "Electronic invoicing" });
  await expect(section).toContainText("Not sent");

  const download = page.waitForEvent("download");
  await section.getByRole("button", { name: /Download the XML/ }).click();
  expect((await download).suggestedFilename()).toBe(
    `${invoice.invoiceNumber}.xml`,
  );

  await section.getByRole("button", { name: "Send to the platform" }).click();
  await section.getByRole("button", { name: "Send", exact: true }).click();
  await expect(section).toContainText("Sent, being checked");
  await expect(
    section.getByRole("button", { name: "Send to the platform" }),
  ).toBeHidden();

  await request.post(
    `${SIMULATOR}/report?number=${invoice.invoiceNumber}&code=210&reason=CMD_ERR`,
  );
  await page.goto("/settings");
  await page.getByRole("button", { name: "Exchange now" }).click();
  await expect(page.getByText("Statuses up to date.")).toBeVisible();

  await page.goto("/revenue-actions");
  await expect(page.getByText("Electronic invoice refused")).toBeVisible();
  await page.goto(`/invoices/${invoice.id}`);
  await expect(section).toContainText("Deposited");
  await expect(section).toContainText("CMD_ERR");
  await expect(section).toContainText("Credit it in full");
});

test("an invoice says what it lacks", async ({ page, request }) => {
  const { email, get, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(daysAgo(3));
  const { data } = await get(`/invoices?subscriptionId=${id}`);
  await signIn(page, email, `/invoices/${data[0].id}`);
  const section = page.getByRole("region", { name: "Electronic invoicing" });
  // Not mandatory on the invoice itself, unlike the address or the VAT.
  await expect(section).toContainText("SIREN of the customer");
  await expect(section.getByRole("button")).toHaveCount(0);
});
