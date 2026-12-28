import { expect, test } from "@playwright/test";

import { createWorkspace, daysAgo, pick, signIn } from "./workspace";

test("a customer subscribes to a second product", async ({ page, request }) => {
  const { create, customer, email, product, subscribe } =
    await createWorkspace(request);
  await subscribe(daysAgo(3));
  const other = await create("/products", { name: "Other offer" });
  for (const [name, productId] of [
    ["Same product", product.id],
    ["Other product", other.id],
  ]) {
    await create("/plans", {
      code: `${name}`.replace(" ", "_").toUpperCase(),
      name,
      productId,
      amount: 2000,
      currency: "EUR",
      interval: "MONTH",
      intervalCount: 1,
      trialDays: 0,
    });
  }
  await signIn(page, email, "/subscriptions");
  await page
    .getByRole("button", { name: "Create subscription" })
    .first()
    .click();
  const submit = page.locator("form button[type=submit]", {
    hasText: "Create subscription",
  });

  await pick(page, "Customer *", customer.email);
  await pick(page, "Product *", product.name);
  await pick(page, "Plan *", "Same product");
  await submit.click();
  await expect(
    page.getByText("Customer already has an active subscription to this"),
  ).toBeVisible();

  await pick(page, "Product *", other.name);
  await pick(page, "Plan *", "Other product");
  await submit.click();
  await expect(submit).toBeHidden();

  await page.goto(`/customers/${customer.id}`);
  await expect(page.getByRole("link", { name: /Ten days/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Other product/ })).toBeVisible();
});

test("a replaced subscription is kept or canceled by an admin", async ({
  page,
  request,
}) => {
  const { email, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(daysAgo(3));
  let isKept = false;
  // Only the migration of older data creates this state, not the API.
  await page.route(`**:3000/subscriptions/${id}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), isReplaced: !isKept },
    });
  });
  await page.route(`**/subscriptions/${id}/keep`, (route) => {
    isKept = true;
    return route.continue();
  });
  await signIn(page, email, `/subscriptions/${id}`);

  await expect(page.getByText("On hold until you decide")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel immediately" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { exact: true, name: "Suspend" }),
  ).toBeHidden();
  await page.getByRole("button", { exact: true, name: "Keep" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();

  await expect(page.getByText("The subscription is kept.")).toBeVisible();
  await expect(page.getByText("Renews automatically")).toBeVisible();
});

test("the delay of the suspension decision is a setting", async ({
  page,
  request,
}) => {
  const { email } = await createWorkspace(request);
  await signIn(page, email, "/settings");
  const field = page.getByLabel(/Days late before a suspension decision/);
  await expect(field).toHaveValue("15");

  await page.getByRole("button", { name: "Edit settings" }).click();
  for (const label of [/Address line 1/, /City/, /Postal code/]) {
    await page.getByLabel(label).fill("Paris");
  }
  await page.getByLabel("Country").selectOption("FR");
  await field.fill("30");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.").first()).toBeVisible();

  await page.reload();
  await expect(field).toHaveValue("30");
});
