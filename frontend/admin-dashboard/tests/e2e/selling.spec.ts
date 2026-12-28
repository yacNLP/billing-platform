import { expect, type Page, test } from "@playwright/test";

import { createWorkspace, makeStaff, signIn } from "./workspace";

const password = "password123";

async function giveReason(page: Page, button: string) {
  await page.getByLabel("Reason").fill("Asked by the company");
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
}

/** Against the simulator of the API tests, which is not Stripe. */
test("an offer is published, tried, bought, then not paid", async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const staff = await createWorkspace(request);
  const [recoveryCode] = await makeStaff(staff);
  await signIn(page, staff.email, "/platform/offers", recoveryCode);
  const name = `Offer ${Date.now()}`;
  const code = name.toLowerCase().replace(" ", "-");

  await page.getByRole("button", { name: "New offer" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Code").fill(code);
  await page.getByLabel("Description in English").fill("For the test");
  await page.getByLabel("Stripe price").fill("price_starter");
  await page.getByLabel("Customers at most").fill("500");
  await page.getByRole("checkbox", { name: "Published" }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Offer saved.")).toBeVisible();
  // The price comes from Stripe.
  await expect(page.getByText(/29\.00 EUR a month/).first()).toBeVisible();

  const visitor = await (
    await browser.newContext({ storageState: "./tests/e2e/english.json" })
  ).newPage();

  try {
    await visitor.goto("/");
    await visitor.getByRole("link", { name: "See the prices" }).click();
    await visitor
      .getByRole("link", { name: `Try ${name} for 14 days` })
      .click();
    await expect(
      visitor.getByText(`${name}: 14 days free, without a payment card.`),
    ).toBeVisible();
    const company = `Buyer ${Date.now()}`;
    const email = `buyer_${Date.now()}@example.com`;
    await visitor.getByLabel("Company name").fill(company);
    await visitor.getByLabel("Your name").fill("Camille");
    await visitor.getByLabel("Admin email").fill(email);
    await visitor.getByLabel("Password").fill(password);
    await visitor.getByLabel("I accept the terms of service").check();
    await visitor.getByRole("button", { name: "Create workspace" }).click();
    await visitor.waitForURL("**/dashboard");

    await visitor.goto("/settings/plan");
    await expect(visitor.getByText(/^Free trial until/)).toBeVisible();
    await expect(visitor.getByText("0 of 500")).toBeVisible();
    await visitor.getByRole("button", { name: `Subscribe to ${name}` }).click();
    await visitor.getByRole("link", { name: "Pay by card" }).click();
    await expect(
      visitor.getByText(/^The first payment is on .+ free trial\.$/),
    ).toBeVisible();

    await visitor
      .getByRole("button", { name: "Manage the subscription" })
      .click();
    await visitor.getByRole("link", { name: "Fail the next payment" }).click();
    await expect(
      visitor.getByText(/^The last payment of RevenueOps failed\./),
    ).toBeVisible();
    await visitor
      .getByRole("button", { name: "Manage the subscription" })
      .click();
    await visitor.getByRole("link", { name: "End now" }).click();
    await expect(
      visitor.getByText(/^The subscription to RevenueOps has ended/),
    ).toBeVisible();

    // Read-only, with an explanation, and nothing is lost.
    await visitor.goto("/products");
    await visitor
      .getByRole("button", { name: /product/i })
      .first()
      .click();
    await visitor.getByRole("dialog").getByLabel(/Name/).fill("New product");
    await visitor
      .getByRole("dialog")
      .getByRole("button", { name: /^(Create|Save)/ })
      .click();
    await expect(
      visitor.getByText(/read-only until its subscription is paid/),
    ).toBeVisible();

    await page.goto("/platform/workspaces?status=ENDED");
    await page.getByLabel("Name or email").fill(email);
    await page.getByRole("button", { name: "Search" }).click();
    await page.getByRole("link", { name: new RegExp(company) }).click();
    await page
      .getByRole("button", { name: "Change the offer or the trial" })
      .click();
    await page.getByLabel("Kind of access").selectOption("PILOT");
    await giveReason(page, "Save");
    await expect(page.getByText("Pilot", { exact: true })).toBeVisible();
  } finally {
    // The other tests create workspaces without an offer.
    await page.goto("/platform/offers");
    await page.getByRole("button", { name: `Edit ${name}` }).click();
    await page.getByRole("checkbox", { name: "Published" }).uncheck();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Offer saved.")).toBeVisible();
  }
});

test("the support visits a company that let it in, and only reads", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const staff = await createWorkspace(request);
  const recoveryCodes = await makeStaff(staff);
  const company = await createWorkspace(request);
  const { workspace } = await company.get("/account");
  const url = `/platform/workspaces/${workspace.id}`;

  await signIn(page, staff.email, url, recoveryCodes[0]);
  await expect(
    page.getByRole("button", { name: "Visit the workspace" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Logout" }).click();

  await signIn(page, company.email, "/settings");
  await page.getByRole("button", { name: "Give access" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Give access" })
    .click();
  await expect(page.getByText(/^Open until/)).toBeVisible();
  await page.getByRole("button", { name: "Logout" }).click();

  await signIn(page, staff.email, url, recoveryCodes[1]);
  await page.getByRole("button", { name: "Visit the workspace" }).click();
  await giveReason(page, "Start the visit");
  await page.waitForURL("**/dashboard");
  await expect(page.getByText(/^Support visit:/)).toBeVisible();
  // It lasts after a reload.
  await page.goto(`/customers/${company.customer.id}`);
  await expect(page.getByText(company.customer.email).first()).toBeVisible();
  await page.getByRole("button", { name: "Leave the workspace" }).click();
  await page.waitForURL(`**${url}`);
  await expect(page.getByText("Support visit ended")).toBeVisible();
  await page.getByRole("button", { name: "Logout" }).click();

  await signIn(page, company.email, "/audit-logs");
  await expect(
    page.getByRole("paragraph").filter({ hasText: "Support visit started" }),
  ).toBeVisible();
});

test("the owner hands the workspace over", async ({ page, request }) => {
  const { create, email } = await createWorkspace(request);
  const next = `next_${Date.now()}@example.com`;
  await create("/team/members", { email: next, password, role: "ADMIN" });
  await signIn(page, email, "/team");
  await page.getByRole("button", { name: "Make owner" }).click();
  await page.getByLabel("Your password").fill(password);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Transfer the ownership" })
    .click();
  await expect(page.getByText(`${next} is now the owner.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Make owner" })).toBeHidden();

  await page.goto("/settings");
  await expect(
    page.getByText("Only the owner of the workspace can close it."),
  ).toBeVisible();
});

test("the legal pages are drafts, and the administration is closed", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Terms of service" }).click();
  await expect(page.getByText(/^Draft: this text has no legal/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Conditions générales de service" }),
  ).toBeVisible();

  const { email } = await createWorkspace(request);
  await signIn(page, email, "/platform/workspaces");
  await expect(
    page.getByText("This page is for the staff of RevenueOps."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Companies" })).toBeHidden();
});
