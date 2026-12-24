import { expect, test } from "@playwright/test";

import { createWorkspace, daysAgo, signIn } from "./workspace";

/** The value of a datetime-local input, in the time zone of the browser. */
const inputValue = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);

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
