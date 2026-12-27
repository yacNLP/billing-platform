import { expect, test } from "@playwright/test";

import {
  createWorkspace,
  customerAddress,
  daysAgo,
  pick,
  signIn,
} from "./workspace";

test("every record can be found and picked, however many there are", async ({
  page,
  request,
}) => {
  const { create, email, plan, product, subscribe } =
    await createWorkspace(request);
  await subscribe(daysAgo(3));
  const suffix = Date.now();
  // The oldest one: a list of the 100 most recent would not hold it.
  const oldest = await create("/customers", {
    name: "Zoé Première",
    email: `first_${suffix}@example.com`,
    ...customerAddress,
  });

  for (let batch = 0; batch < 11; batch += 1) {
    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        create("/customers", {
          name: `Client ${batch}-${index}`,
          email: `client_${batch}_${index}_${suffix}@example.com`,
        }),
      ),
    );
  }

  await signIn(page, email, "/subscriptions");
  // Its fields must not be mistaken for those of the form.
  await page.getByRole("button", { name: "Adjust filters" }).click();
  await page
    .getByRole("button", { name: "Create subscription" })
    .first()
    .click();

  // With the keyboard alone, and without closing the drawer around it.
  const customerField = page.getByRole("combobox", { name: "Customer *" });
  await customerField.click();
  await expect(page.getByText(/^20 of 112 results/)).toBeVisible();
  await customerField.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  await customerField.fill("première");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1);
  await customerField.press("ArrowDown");
  await customerField.press("Enter");
  await expect(customerField).toHaveValue(`${oldest.name} · ${oldest.email}`);

  await pick(page, "Product *", product.name);
  await pick(page, "Plan *", plan.code);
  await page
    .locator("form button[type=submit]", { hasText: "Create subscription" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The lists show the names, and filter on any customer.
  await page.goto("/invoices");
  await expect(
    page.getByText(`${oldest.name} · ${oldest.email}`),
  ).toBeVisible();
  await page.getByRole("button", { name: "Adjust filters" }).click();
  await pick(page, "Customer", "Client 3-4");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(
    page.getByText("No invoices match the current filters."),
  ).toBeVisible();
  await expect(page.getByText("Customer: Client 3-4")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search" }).fill("zoé");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/search=zo/);
  await page.getByRole("button", { name: "Clear customer" }).click();
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/search=zo/);
  await expect(page).not.toHaveURL(/customerId/);
  await expect(
    page.getByText(`${oldest.name} · ${oldest.email}`),
  ).toBeVisible();
});

test("a payment is recorded from a search, and shown on the customer", async ({
  page,
  request,
}) => {
  const { customer, email, get, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(daysAgo(3));
  const { data: invoices } = await get(`/invoices?subscriptionId=${id}`);

  await signIn(page, email, "/payments");
  await page.getByRole("button", { name: "Create payment" }).first().click();
  await pick(page, "Invoice *", invoices[0].invoiceNumber);
  await expect(page.getByLabel("Amount *")).toHaveValue("10.00");
  await page
    .locator("form button[type=submit]", { hasText: "Create payment" })
    .click();
  await expect(page.getByText("Payment #")).toBeVisible();
  await expect(page.getByText(invoices[0].invoiceNumber)).toBeVisible();

  await page.goto(`/customers/${customer.id}`);
  await expect(page.getByText(/^Total paid10\.00 EUR$/)).toBeVisible();
  await expect(page.getByText(/^Amount due0\.00 EUR$/)).toBeVisible();
  await page.getByRole("link", { name: `Ten days · #${id}` }).click();
  await expect(page).toHaveURL(new RegExp(`/subscriptions/${id}$`));
});

test("a scheduled cancellation can be undone", async ({ page, request }) => {
  const { email, patch, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(daysAgo(3));
  await patch(`/subscriptions/${id}/cancel`, { cancelAtPeriodEnd: true });

  await signIn(page, email, `/subscriptions/${id}`);
  await expect(page.getByText("Scheduled cancellation")).toBeVisible();
  await page.getByRole("button", { name: "Undo cancellation" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();

  await expect(page.getByText("The subscription renews again.")).toBeVisible();
  await expect(page.getByText("Scheduled cancellation")).toHaveCount(0);
  await expect(
    page.getByText(/^Renewal behaviorRenews automatically$/),
  ).toBeVisible();
});

test("a subscription recorded in advance says that nothing is billed yet", async ({
  page,
  request,
}) => {
  const { email, get, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(daysAgo(-10));
  expect((await get(`/invoices?subscriptionId=${id}`)).total).toBe(0);

  await signIn(page, email, `/subscriptions/${id}`);
  await expect(page.getByText("Not started yet")).toBeVisible();
  await expect(page.getByText(/Nothing is billed before/)).toBeVisible();
  await expect(
    page.getByRole("button", { exact: true, name: "Suspend" }),
  ).toHaveCount(0);
  await page.goto("/subscriptions");
  await expect(page.getByText("Not started yet")).toBeVisible();
});
