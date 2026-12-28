import { expect, test } from "@playwright/test";

import { TERMS_VERSION } from "../../src/features/legal/documents";

import { pick } from "./workspace";

const apiUrl = process.env.E2E_API_URL ?? "http://localhost:3000";
const password = "password123";

test("the invoice form does not offer to bill a free trial", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const email = `trial_${suffix}@example.com`;
  const signup = await request.post(`${apiUrl}/auth/signup`, {
    data: {
      companyName: "Trial workspace",
      email,
      locale: "en",
      password,
      acceptedTerms: TERMS_VERSION,
    },
  });
  const { accessToken } = await signup.json();

  async function create(path: string, data: object) {
    const response = await request.post(`${apiUrl}${path}`, {
      data,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(response.status()).toBe(201);
    return response.json();
  }

  const product = await create("/products", { name: "Product" });
  const plan = await create("/plans", {
    code: `TRIAL_${suffix}`,
    name: "Trial plan",
    productId: product.id,
    amount: 1000,
    currency: "EUR",
    interval: "MONTH",
    intervalCount: 1,
    trialDays: 14,
  });
  const customer = await create("/customers", {
    name: "Customer",
    email: `customer_${suffix}@example.com`,
  });
  const subscription = await create("/subscriptions", {
    customerId: customer.id,
    planId: plan.id,
  });

  await page.goto("/login?next=/invoices");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Create invoice" }).first().click();
  await pick(page, "Subscription *", `#${subscription.id}`);

  await expect(page.getByText(/in a free trial until/)).toBeVisible();
  await expect(page.getByLabel(/Period start/)).toHaveValue(
    subscription.trialEnd.slice(0, 10),
  );
  await expect(page.getByLabel(/Period end/)).toHaveValue("");
});
