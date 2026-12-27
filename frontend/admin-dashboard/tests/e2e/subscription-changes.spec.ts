import { expect, type Page, test } from "@playwright/test";

import { createWorkspace, daysAgo, pick, signIn } from "./workspace";

const openChange = async (page: Page) => {
  await page.getByRole("button", { name: "Change plan or quantity" }).click();
  return page.getByRole("dialog", { name: "Change plan or quantity" });
};

test("a quantity goes up now, down later, and the plan changes", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const { create, email, get, product, subscribe } =
    await createWorkspace(request);
  await create("/plans", {
    code: `PRO_${Date.now()}`,
    name: "Pro",
    productId: product.id,
    amount: 5000,
    currency: "EUR",
    interval: "MONTH",
    intervalCount: 1,
    trialDays: 0,
  });
  const { id } = await subscribe(daysAgo(3));
  await signIn(page, email, `/subscriptions/${id}`);
  const section = page.getByRole("region", { name: "Price and quantity" });
  await expect(section).toContainText("10.00 EUR");

  // Now: seven days of ten are left, for two more units.
  let dialog = await openChange(page);
  await dialog.getByLabel("Quantity *").fill("0");
  await dialog.getByRole("button", { name: "Preview consequences" }).click();
  await expect(dialog.getByRole("alert")).toContainText("a whole number");
  await dialog.getByLabel("Quantity *").fill("3");
  await dialog.getByLabel("When").selectOption("NOW");
  await dialog.getByRole("button", { name: "Preview consequences" }).click();
  const consequences = dialog.getByRole("group", { name: "Consequences" });
  await expect(consequences).toContainText("7 of 10");
  await expect(consequences).toContainText("An invoice of 14.00 EUR");
  // Another value has to be previewed again.
  await dialog.getByLabel("Quantity *").fill("2");
  await expect(consequences).toHaveCount(0);
  await dialog.getByLabel("Quantity *").fill("3");
  await dialog.getByRole("button", { name: "Preview consequences" }).click();
  await dialog.getByRole("button", { name: "Confirm the change" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(section).toContainText("30.00 EUR (3 × 10.00 EUR)");
  const changes = section.getByRole("list", {
    name: "Changes of plan or quantity",
  });
  await expect(changes).toContainText(
    "1 × Ten days (10.00 EUR) → 3 × Ten days",
  );
  await expect(changes).toContainText("14.00 EUR");

  // Later: nothing is issued, and it can still be forgotten.
  dialog = await openChange(page);
  await dialog.getByLabel("Quantity *").fill("1");
  await dialog.getByRole("button", { name: "Preview consequences" }).click();
  await expect(dialog.getByRole("group")).toContainText("10.00 EUR for each");
  await dialog.getByRole("button", { name: "Confirm the change" }).click();
  await expect(section).toContainText("becomes 1 × Ten days");
  await section.getByRole("button", { name: "Forget this change" }).click();
  await expect(section).not.toContainText("becomes 1 × Ten days");
  await expect(changes).toContainText("Forgotten on");

  // Another billing interval waits for the next period.
  dialog = await openChange(page);
  await pick(page, "New plan", "Pro");
  await expect(dialog).toContainText("it can only start at the next period");
  await dialog.getByRole("button", { name: "Preview consequences" }).click();
  await dialog.getByRole("button", { name: "Confirm the change" }).click();
  await expect(section).toContainText("becomes 3 × Pro, 50.00 EUR / month");

  const { data } = await get(`/invoices?subscriptionId=${id}`);
  expect(data.map(({ amountDue }: { amountDue: number }) => amountDue)).toEqual(
    expect.arrayContaining([1000, 1400]),
  );
  expect(data).toHaveLength(2);
});

test("a decrease of a paid period says what to give back", async ({
  page,
  request,
}) => {
  const { create, email, get, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(daysAgo(0));
  await signIn(page, email, `/subscriptions/${id}`);
  const section = page.getByRole("region", { name: "Price and quantity" });
  const change = async (quantity: string) => {
    const dialog = await openChange(page);
    await dialog.getByLabel("Quantity *").fill(quantity);
    await dialog.getByLabel("When").selectOption("NOW");
    await dialog.getByRole("button", { name: "Preview consequences" }).click();
    return dialog;
  };
  let dialog = await change("2");
  await dialog.getByRole("button", { name: "Confirm the change" }).click();
  await expect(section).toContainText("20.00 EUR (2 × 10.00 EUR)");

  const { data } = await get(`/invoices?subscriptionId=${id}`);
  for (const invoice of data) {
    await create("/payments", {
      invoiceId: invoice.id,
      amount: invoice.amountDue,
      currency: "EUR",
      status: "SUCCESS",
      paidAt: new Date().toISOString(),
      provider: "bank transfer",
    });
  }

  dialog = await change("1");
  const consequences = dialog.getByRole("group", { name: "Consequences" });
  await expect(consequences).toContainText("A credit note of 10.00 EUR");
  await expect(consequences).toContainText("10.00 EUR, already paid");
  await dialog.getByRole("button", { name: "Confirm the change" }).click();
  await expect(section).toContainText("-10.00 EUR");
});

test("a discount is given at creation, replaced, then ended", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const { customer, email, get, plan, product } =
    await createWorkspace(request);
  await signIn(page, email, "/subscriptions");
  await page.getByRole("button", { name: "Create subscription" }).click();
  let dialog = page.getByRole("dialog");
  await pick(page, "Customer *", customer.name);
  await pick(page, "Product *", product.name);
  await pick(page, "Plan *", plan.name);
  await dialog.getByLabel("Quantity *").fill("2");
  await dialog.getByLabel("Discount").selectOption("RATE");
  await dialog.getByLabel("Percentage (%) *").fill("10");
  await dialog.getByLabel("Number of periods").fill("1");
  await dialog.getByRole("button", { name: "Create subscription" }).click();
  await expect(dialog).toHaveCount(0);

  const { data } = await get("/subscriptions");
  await page.goto(`/subscriptions/${data[0].id}`);
  const section = page.getByRole("region", { name: "Price and quantity" });
  await expect(section).toContainText("18.00 EUR (2 × 10.00 EUR − 2.00 EUR)");
  await expect(section).toContainText("10% until");

  // The discounted line explains its amount.
  const invoices = await get(`/invoices?subscriptionId=${data[0].id}`);
  await page.goto(`/invoices/${invoices.data[0].id}`);
  await expect(page.getByText("Discount: −2.00 EUR")).toBeVisible();

  await page.goto(`/subscriptions/${data[0].id}`);
  await section.getByRole("button", { name: "Discount" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Discount").selectOption("AMOUNT");
  await dialog.getByLabel("Amount excl. VAT (EUR) *").fill("20");
  await dialog.getByRole("button", { name: "Save the discount" }).click();
  await expect(dialog.getByRole("alert")).toContainText("must be lower");
  await dialog.getByLabel("Amount excl. VAT (EUR) *").fill("5");
  await dialog.getByRole("button", { name: "Save the discount" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(section).toContainText("15.00 EUR (2 × 10.00 EUR − 5.00 EUR)");

  await section.getByRole("button", { name: "Discount" }).click();
  await dialog.getByRole("button", { name: "End it from the next" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(section).not.toContainText("15.00 EUR");
});
