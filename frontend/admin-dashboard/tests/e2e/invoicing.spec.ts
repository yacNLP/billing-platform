import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { createWorkspace, pick, signIn } from "./workspace";

const seller = {
  companyName: "Éditions Łódź",
  billingEmail: "facturation@example.com",
  addressLine1: "12 rue de l’Église",
  city: "Besançon",
  postalCode: "25000",
  country: "FR",
  defaultCurrency: "EUR",
  paymentTerms: 30,
  siren: "303265045",
  vatNumber: "FR40303265045",
  vatRegime: "STANDARD",
  legalForm: "SAS",
  shareCapital: "10 000 €",
};

const buyer = {
  siren: "732829320",
  addressLine1: "1 place Bellecour",
  postalCode: "69002",
  city: "Lyon",
  country: "FR",
};

type Workspace = Awaited<ReturnType<typeof createWorkspace>>;

/** The first one of a subscription: 10.00 EUR without VAT, 12.00 EUR with it. */
async function createInvoice(workspace: Workspace) {
  await workspace.put("/tenant-settings", seller);
  await workspace.patch(`/customers/${workspace.customer.id}`, buyer);
  await workspace.subscribe(new Date());
  const { data } = await workspace.get("/invoices");

  return data[0];
}

const toDay = (date: Date) => date.toISOString().slice(0, 10);

const drawer = (page: Page) => page.getByRole("dialog");

async function openForm(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
  await expect(drawer(page).getByRole("heading", { name })).toBeVisible();
}

test("a company chooses its VAT, completes a customer and bills lines", async ({
  page,
  request,
}) => {
  const { customer, email, get, plan, product } = await createWorkspace(
    request,
    "en",
    "New company",
    false,
  );

  // Nothing is billed before the mandatory details are there.
  await signIn(page, email, "/subscriptions");
  await page
    .getByRole("button", { name: "Create subscription" })
    .first()
    .click();
  const subscriptionForm = drawer(page);
  await pick(page, "Customer *", customer.name);
  await pick(page, "Product *", product.name);
  await pick(page, "Plan *", plan.code);
  const notice = subscriptionForm.getByText("no invoice can be issued yet");
  await expect(notice).toBeVisible();
  const submit = subscriptionForm.locator("button[type=submit]");
  await submit.click();
  await expect(subscriptionForm.getByRole("alert")).toContainText(
    "No invoice can be issued before the customer Customer is complete",
  );
  expect((await get("/subscriptions")).total).toBe(0);
  const formPage = page;
  page = await page.context().newPage();
  await page.goto("/settings");
  await expect(page.getByText(/legal form, SIREN, address/)).toBeVisible();

  await page.getByRole("button", { name: "Edit settings" }).click();
  await page
    .getByRole("combobox", { name: "VAT", exact: true })
    .selectOption("STANDARD");
  await expect(page.getByText(/the VAT is added to them/)).toBeVisible();
  await page.getByRole("button", { name: "Save settings" }).click();
  // The law requires to say who bills it.
  await expect(page.getByRole("alert").first()).toContainText("SIREN");
  await page.getByLabel("SIREN").fill("303 265 045");
  await page.getByLabel("Address line 1").fill("12 rue de l’Église");
  await page.getByLabel("City", { exact: true }).fill("Besançon");
  await page.getByLabel("Postal code").fill("25000");
  await page.getByLabel("Country").selectOption("FR");
  await page.getByLabel("VAT number").fill("FR40303265045");
  await page.getByLabel("Legal form").fill("SASU");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.").first()).toBeVisible();
  // Asked afterwards: only this form of company has one.
  await expect(page.getByText(/^Your company : share capital\./)).toBeVisible();
  await page.getByRole("button", { name: "Edit settings" }).click();
  await page.getByLabel("Share capital").fill("1 000 €");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("no invoice can be issued yet")).toHaveCount(0);

  await page.getByRole("link", { name: "Customers" }).click();
  await page.getByRole("link", { name: "Details" }).click();
  await expect(page.getByText(/^To complete before the next/)).toContainText(
    "address, postal code, city, country, SIREN",
  );
  await openForm(page, "Edit customer");
  let form = drawer(page);
  await form.getByLabel("Address", { exact: true }).fill("1 place Bellecour");
  await form.getByLabel("Postal code").fill("69002");
  await form.getByLabel("City").fill("Lyon");
  await form.getByLabel("Country").selectOption("FR");
  await form.getByLabel("SIREN").fill("732 829 320");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByText(/^To complete before the next/)).toHaveCount(0);
  await expect(
    page.getByText("1 place Bellecour, 69002 Lyon, France"),
  ).toBeVisible();

  await page.close();
  page = formPage;

  // The form kept what was typed.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(notice).toHaveCount(0);
  await submit.click();
  await expect(subscriptionForm).toHaveCount(0);
  const [subscription] = (await get("/subscriptions")).data;
  form = drawer(page);

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByRole("button", { name: "Create invoice" }).first().click();
  await pick(page, "Subscription *", `#${subscription.id}`);
  await form.getByLabel("Description of line 1 *").fill("Abonnement");
  await form.getByRole("button", { name: "Add a line" }).click();
  const second = form.getByRole("group", { name: "Line 2" });
  await second.getByLabel(/^Description/).fill("Livre");
  await second.getByLabel("Quantity *").fill("3");
  await second.getByLabel("Unit price excl. VAT *").fill("0,99");
  await second.getByLabel("VAT rate (%) *").fill("5,5");
  // The current period is already billed.
  const nextStart = new Date(subscription.currentPeriodEnd);
  await form.getByLabel("Period start *").fill(toDay(nextStart));
  nextStart.setUTCDate(nextStart.getUTCDate() + 10);
  await form.getByLabel("Period end *").fill(toDay(nextStart));
  await expect(form.getByLabel("Totals")).toHaveText(
    /Total excl. VAT12\.97 EUR.*VAT 20%2\.00 EUR.*VAT 5\.5%0\.16 EUR.*Total incl. VAT15\.13 EUR/,
  );
  await form.getByRole("button", { name: "Create invoice" }).click();
  await expect(form).toHaveCount(0);

  await page
    .getByRole("listitem")
    .filter({ hasText: "15.13 EUR" })
    .getByRole("link", { name: "Details" })
    .click();
  // The same total as the one shown before.
  await expect(page.getByText(/^Total incl\. VAT15\.13 EUR$/)).toBeVisible();
  await expect(page.getByRole("cell", { name: "Livre" })).toBeVisible();
});

test("an invoice is paid in two times, and a payment is canceled", async ({
  page,
  request,
}) => {
  const workspace = await createWorkspace(request);
  const invoice = await createInvoice(workspace);
  await signIn(page, workspace.email, `/invoices/${invoice.id}`);
  const form = drawer(page);

  await openForm(page, "Record payment");
  await expect(form.getByLabel("Amount *")).toHaveValue("12.00");
  await form.getByLabel("Amount *").fill("5");
  await expect(form.getByText(/7\.00 EUR will still be due/)).toBeVisible();
  await form.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText(/^Remaining amount7\.00 EUR$/)).toBeVisible();

  await openForm(page, "Record payment");
  await form.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText(/^Remaining amount0\.00 EUR$/)).toBeVisible();

  await page
    .getByRole("button", { name: "Cancel the payment of 5.00 EUR" })
    .click();
  await form.getByLabel("Reason").fill("Wrong invoice");
  await form.getByRole("button", { name: "Cancel this payment" }).click();
  await expect(page.getByText(/^Remaining amount5\.00 EUR$/)).toBeVisible();
  // It stays in the history.
  await expect(page.getByText("Wrong invoice")).toBeVisible();
});

test("a paid invoice is credited, then refunded", async ({ page, request }) => {
  const workspace = await createWorkspace(request);
  const invoice = await createInvoice(workspace);
  await workspace.patch(`/invoices/${invoice.id}/paid`);
  await signIn(page, workspace.email, `/invoices/${invoice.id}`);
  const form = drawer(page);

  await openForm(page, "Create credit note");
  await form.getByLabel("What to credit").selectOption("partial");
  await form.getByLabel("Ten days").fill("99");
  await expect(form.getByRole("alert")).toContainText("at most what is left");
  await form.getByLabel("Ten days").fill("2.50");
  await form.getByLabel("Reason").fill("Geste commercial");
  await expect(form.getByText(/^Total credited3\.00 EUR$/)).toBeVisible();
  await expect(form.getByText(/^Then to give back.*3\.00 EUR$/)).toBeVisible();
  await form.getByRole("button", { name: "Create credit note" }).click();
  await expect(
    page.getByText(/^To give back to the customer3\.00 EUR$/),
  ).toBeVisible();

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Download CN-/ }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^CN-.*\.pdf$/);
  expect((await readFile(await download.path())).toString("latin1", 0, 5)).toBe(
    "%PDF-",
  );

  await openForm(page, "Record refund");
  await expect(form.getByLabel("Amount in EUR")).toHaveValue("3.00");
  await form.getByLabel("Reason").fill("Avoir");
  await form.getByRole("button", { name: "Record refund" }).click();
  await expect(page.getByText(/^To give back/)).toHaveCount(0);
  await page
    .getByRole("button", { name: "Cancel the refund of 3.00 EUR" })
    .click();
  await form.getByLabel("Reason").fill("Not sent");
  await form.getByRole("button", { name: "Cancel this refund" }).click();
  await expect(
    page.getByText(/^To give back to the customer3\.00 EUR$/),
  ).toBeVisible();

  await page.getByRole("link", { name: "Action Center" }).click();
  await expect(page.getByText(/^Refund due on invoice/)).toBeVisible();
});

test("a wrong invoice is credited, then replaced for the same period", async ({
  page,
  request,
}) => {
  const workspace = await createWorkspace(request);
  const invoice = await createInvoice(workspace);
  await signIn(page, workspace.email, `/invoices/${invoice.id}`);
  const form = drawer(page);

  await openForm(page, "Create credit note");
  await form.getByLabel("Reason").fill("Wrong price");
  await expect(form.getByText(/^Total credited12\.00 EUR$/)).toBeVisible();
  await form.getByRole("button", { name: "Create credit note" }).click();
  await expect(page.getByText("VOID").first()).toBeVisible();

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByRole("button", { name: "Create invoice" }).first().click();
  await pick(page, "Subscription *", `#${invoice.subscriptionId}`);
  await form.getByLabel("Unit price excl. VAT *").fill("20");
  await form.getByRole("button", { name: "Create invoice" }).click();
  await expect(page.getByText("Remaining 24.00 EUR")).toBeVisible();
});

test("a form that was filled is not lost by accident", async ({
  page,
  request,
}) => {
  const { email } = await createWorkspace(request);
  await signIn(page, email, "/customers");
  const form = drawer(page);

  await page.getByRole("button", { name: "Create customer" }).first().click();
  await form.getByRole("textbox", { name: "Name" }).fill("Typed");
  await page.keyboard.press("Escape");
  await expect(form.getByRole("alert")).toContainText("will be lost");
  await form.getByRole("button", { name: "Keep editing" }).click();
  await expect(form.getByLabel("Name")).toHaveValue("Typed");

  await form.getByRole("button", { name: "Close", exact: true }).click();
  await form.getByRole("button", { name: "Close without saving" }).click();
  await expect(form).toHaveCount(0);

  // Nothing to lose: it closes at once.
  await page.getByRole("button", { name: "Create customer" }).first().click();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
});
