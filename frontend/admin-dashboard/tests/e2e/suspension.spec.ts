import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

const apiUrl = process.env.E2E_API_URL ?? "http://localhost:3000";
const password = "password123";
const DAY_MS = 24 * 60 * 60 * 1000;

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

/** The value of a datetime-local input, in the time zone of the browser. */
const inputValue = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);

async function createWorkspace(request: APIRequestContext) {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const email = `suspension_${suffix}@example.com`;
  const signup = await request.post(`${apiUrl}/auth/signup`, {
    data: { companyName: "Suspension workspace", email, password },
  });
  const { accessToken } = await signup.json();
  const headers = { authorization: `Bearer ${accessToken}` };

  async function create(path: string, data: object) {
    const response = await request.post(`${apiUrl}${path}`, { data, headers });
    expect(response.status(), await response.text()).toBe(201);
    return response.json();
  }

  const product = await create("/products", { name: "Product" });
  const plan = await create("/plans", {
    code: `PLAN_${suffix}`,
    name: "Ten days",
    productId: product.id,
    amount: 1000,
    currency: "EUR",
    interval: "DAY",
    intervalCount: 10,
    trialDays: 0,
  });
  const customer = await create("/customers", {
    name: "Customer",
    email: `customer_${suffix}@example.com`,
  });
  const subscribe = (startDate: Date) =>
    create("/subscriptions", {
      customerId: customer.id,
      planId: plan.id,
      startDate: startDate.toISOString(),
    });

  return { customer, email, plan, product, subscribe };
}

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`**${next}`);
}

test("an admin suspends and resumes a subscription", async ({
  page,
  request,
}) => {
  const { email, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(daysAgo(8));
  await signIn(page, email, `/subscriptions/${id}`);

  await page.getByRole("button", { exact: true, name: "Suspend" }).click();
  await page
    .getByLabel("Service suspended on")
    .fill(inputValue(daysAgo(3)));
  await page.getByRole("button", { name: "Preview consequences" }).click();
  const consequences = page.getByRole("group", { name: "Consequences" });
  await expect(consequences).toContainText("Kept, due in full");
  await expect(consequences).toContainText("10.00 EUR on 1 invoice");
  await page.getByLabel(/Note, kept/).fill("Customer asked for a break");
  await page.getByRole("button", { name: "Confirm suspension" }).click();

  await expect(page.getByText("Suspension recorded.")).toBeVisible();
  await expect(page.getByText("SUSPENDED", { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel("Suspensions")).toContainText(
    "Customer asked for a break",
  );
  await expect(page.getByLabel("Status changes")).toContainText(
    "ACTIVE → SUSPENDED",
  );

  await page.getByRole("button", { exact: true, name: "Resume" }).click();
  await page.getByRole("button", { name: "Preview consequences" }).click();
  await expect(consequences).toContainText("Current billing cycle kept");
  await page.getByRole("button", { name: "Confirm resumption" }).click();
  await expect(page.getByText("Resumption recorded.")).toBeVisible();
  await expect(page.getByText("ACTIVE", { exact: true }).first()).toBeVisible();
});

test("an invoice of a suspended period needs a decision", async ({
  page,
  request,
}) => {
  const { email, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(daysAgo(12));
  await signIn(page, email, "/admin-jobs");

  // The renewal of the second period, after its dry run.
  await page.getByRole("button", { name: "Start with a dry run" }).click();
  const dryRun = page.getByRole("group", { name: "Dry run" });
  await expect(dryRun).toContainText(`Subscription #${id}`);
  await expect(dryRun).toContainText("1 invoice(s) for a total of 10.00 EUR");
  await dryRun.getByRole("button", { name: "Confirm run" }).click();
  await expect(
    page.getByText("Subscription renewal job completed."),
  ).toBeVisible();

  await page.goto(`/subscriptions/${id}`);
  await page.getByRole("button", { exact: true, name: "Suspend" }).click();
  await page
    .getByLabel("Service suspended on")
    .fill(inputValue(daysAgo(6)));
  await page.getByRole("button", { name: "Preview consequences" }).click();
  await expect(
    page.getByRole("group", { name: "Consequences" }),
  ).toContainText("To regularize");
  await page.getByRole("button", { name: "Confirm suspension" }).click();
  await expect(page.getByText("Suspension recorded.")).toBeVisible();

  await page.getByRole("button", { exact: true, name: "Resume" }).click();
  await page.getByRole("button", { name: "Preview consequences" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm resumption" }),
  ).toBeDisabled();
  await page
    .getByRole("group", { name: "Consequences" })
    .getByRole("link", { name: /INV-/ })
    .click();

  await page.getByLabel(/Void it/).check();
  await page.getByLabel(/Reason, kept/).fill("Service was cut");
  await page.getByRole("button", { name: "Record decision" }).click();
  await expect(page.getByText("Decision recorded.")).toBeVisible();
  await expect(page.getByText("VOID", { exact: true }).first()).toBeVisible();

  await page.goto("/dashboard");
  await expect(
    page.locator("div").filter({ hasText: /^Suspended MRR30\.\d\d EUR/ }),
  ).toBeVisible();
});

test("replacing a suspended subscription has to be confirmed", async ({
  page,
  request,
}) => {
  const { customer, email, plan, product, subscribe } =
    await createWorkspace(request);
  const { id } = await subscribe(daysAgo(3));
  await signIn(page, email, `/subscriptions/${id}`);
  await page.getByRole("button", { exact: true, name: "Suspend" }).click();
  await page.getByRole("button", { name: "Preview consequences" }).click();
  await page.getByRole("button", { name: "Confirm suspension" }).click();
  await expect(page.getByText("Suspension recorded.")).toBeVisible();

  await page.goto("/subscriptions");
  await page.getByRole("button", { name: "Create subscription" }).first().click();
  await page.getByLabel("Customer *").selectOption(String(customer.id));
  await page.getByLabel("Product *").selectOption(String(product.id));
  await page.getByLabel("Plan *").selectOption(String(plan.id));
  await expect(
    page.getByText("This replaces an existing subscription"),
  ).toBeVisible();
  const submit = page.locator("form button[type=submit]", {
    hasText: "Create subscription",
  });
  await submit.click();
  await expect(
    page.getByText("Please confirm the replacement first."),
  ).toBeVisible();

  await page.getByLabel("I confirm this replacement").check();
  await submit.click();
  await expect(page.getByLabel("I confirm this replacement")).toBeHidden();

  await page.goto(`/subscriptions/${id}`);
  await expect(
    page.getByText("CANCELED", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByLabel("Suspensions")).toContainText("replaced");
});
