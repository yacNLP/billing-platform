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
  const row = page.getByRole("listitem").filter({
    hasText: invoices[0].invoiceNumber,
  });
  await expect(row).toContainText("10.00 EUR");
  // Said only when something remains.
  await expect(row).not.toContainText("Remaining");
});

test("the dashboard separates the MRR from what was collected", async ({
  page,
  request,
}) => {
  const { create, email, get, subscribe } = await createWorkspace(request);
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
    page.getByText(/^Total collectedRefunds deducted10\.00 EUR$/),
  ).toBeVisible();
  await expect(page.getByLabel("Currency of the amounts")).toHaveCount(0);

  // Amounts in two currencies are never added up: the user chooses one. The API
  // no longer creates such data, but an older version could.
  await page.route("**/analytics/summary*", async (route) => {
    const currency =
      new URL(route.request().url()).searchParams.get("currency") ?? "EUR";
    const response = await route.fetch();
    return route.fulfill({
      response,
      json: {
        ...(await response.json()),
        currency,
        currencies: ["EUR", "USD"],
        totalRevenuePaid: currency === "EUR" ? 1000 : 2500,
      },
    });
  });
  await page.reload();
  await expect(page.getByLabel("Currency of the amounts")).toHaveValue("EUR");
  await page.getByLabel("Currency of the amounts").selectOption("USD");
  await expect(
    page.getByText(/^Total collectedRefunds deducted25\.00 USD$/),
  ).toBeVisible();
  await expect(page.getByText(/\d EUR/)).toHaveCount(0);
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
    page.getByText(/^Renewal behaviorOn hold until you decide$/),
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

test.describe("far from Greenwich", () => {
  test.use({ timezoneId: "America/Guadeloupe" });

  test("the days are the ones of the document", async ({ page, request }) => {
    const { email, get, subscribe } = await createWorkspace(request);
    const { id } = await subscribe(daysAgo(3));
    const { data: invoices } = await get(`/invoices?subscriptionId=${id}`);

    await signIn(page, email, `/invoices/${invoices[0].id}`);
    const day = (offset: number) =>
      new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(daysAgo(3 - offset));
    // Ten days: the last one is the day before the next period.
    await expect(
      page.getByText(`${day(0)} → ${day(9)}`, { exact: true }),
    ).toBeVisible();
  });
});
