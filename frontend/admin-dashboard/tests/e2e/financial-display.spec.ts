import { expect, test } from "@playwright/test";

import { createWorkspace, daysAgo, signIn } from "./workspace";

test("a void invoice is not due any more", async ({ page, request }) => {
  const { customer, email, get, patch, subscribe } =
    await createWorkspace(request);
  const { id } = await subscribe(daysAgo(3));
  const { data: invoices } = await get(`/invoices?subscriptionId=${id}`);
  await patch(`/invoices/${invoices[0].id}/void`);

  await signIn(page, email, `/customers/${customer.id}`);
  await expect(page.getByText(/^Amount due0\.00 EUR$/)).toBeVisible();

  await page.goto(`/invoices/${invoices[0].id}`);
  await expect(page.getByText(/^Remaining amount0\.00 EUR$/)).toBeVisible();

  await page.goto("/invoices");
  await expect(page.getByText("Remaining 0.00 EUR")).toBeVisible();
});

test("the dashboard separates the MRR from what was collected", async ({
  page,
  request,
}) => {
  const { create, email, get, plan, product, subscribe } =
    await createWorkspace(request);
  const { id } = await subscribe(daysAgo(3));
  const { data: invoices } = await get(`/invoices?subscriptionId=${id}`);
  await create("/payments", {
    invoiceId: invoices[0].id,
    status: "SUCCESS",
    amount: invoices[0].amountDue,
    currency: "EUR",
    paidAt: new Date().toISOString(),
  });

  await signIn(page, email, "/dashboard");
  await expect(
    page.getByText("It is not the revenue really collected."),
  ).toBeVisible();
  await expect(
    page.getByText(
      /^Total collectedBefore refunds made outside RevenueOps10\.00 EUR$/,
    ),
  ).toBeVisible();
  await expect(page.getByText("without any conversion")).toHaveCount(0);

  // Amounts in two currencies are never shown as if they were in one.
  const other = await create("/customers", {
    name: "Other customer",
    email: `usd_${Date.now()}@example.com`,
  });
  const usdPlan = await create("/plans", {
    code: `${plan.code}_USD`,
    name: "Dollars",
    productId: product.id,
    amount: 1000,
    currency: "USD",
    interval: "MONTH",
    intervalCount: 1,
    trialDays: 0,
  });
  await create("/subscriptions", { customerId: other.id, planId: usdPlan.id });
  await page.reload();
  await expect(page.getByText("without any conversion")).toBeVisible();
  await expect(page.getByText(/10\.00 EUR \+ USD/).first()).toBeVisible();
});

test("a replaced subscription never announces a renewal", async ({
  page,
  request,
}) => {
  const { email, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(daysAgo(3));
  // Only older versions leave this state, so the API cannot create it.
  await page.route(`**/subscriptions/${id}`, async (route) => {
    if (route.request().resourceType() !== "fetch") {
      return route.fallback();
    }

    const response = await route.fetch();
    return route.fulfill({
      response,
      json: {
        ...(await response.json()),
        status: "PAST_DUE",
        isReplaced: true,
      },
    });
  });

  await signIn(page, email, `/subscriptions/${id}`);

  await expect(
    page.getByText(/^Renewal behaviorReplaced, never renews$/),
  ).toBeVisible();
  await expect(
    page.getByText(/^Next renewalNo renewal scheduled$/),
  ).toBeVisible();
  await expect(page.getByText("Renews automatically")).toHaveCount(0);
  await expect(
    page.getByRole("button", { exact: true, name: "Suspend" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Cancel at period end" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Cancel immediately" }),
  ).toBeVisible();
});
