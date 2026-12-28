import { expect, type Page, request as requests, test } from "@playwright/test";

import { receivedLink } from "./mailbox";
import {
  chooseEnglish,
  createWorkspace,
  makeStaff,
  phoneCode,
  signIn,
} from "./workspace";

const password = "password123";
const topbar = (page: Page) => page.getByRole("banner");
const account = (page: Page) => page.getByRole("link", { name: "My account" });

test("two-factor authentication is turned on, asked, then turned off", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const { email, verifyEmail } = await createWorkspace(request);
  await verifyEmail();
  await signIn(page, email, "/account");

  await page
    .getByRole("button", { name: "Turn on two-factor authentication" })
    .click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel("Current password").fill(password);
  await drawer.getByRole("button", { name: "Continue" }).click();
  await expect(
    drawer.getByRole("img", { name: "QR code for the app" }),
  ).toBeVisible();
  const secret = (
    (await drawer.getByText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/).textContent()) ??
    ""
  ).replaceAll(" ", "");

  await drawer.getByLabel("Code of the app").fill("000000");
  await drawer.getByRole("button", { name: "Turn on" }).click();
  await expect(drawer.getByRole("alert")).toHaveText("The code is not correct");
  await drawer.getByLabel("Code of the app").fill(phoneCode(secret, -1));
  await drawer.getByRole("button", { name: "Turn on" }).click();

  const codes = drawer.getByRole("list", { name: "Recovery codes" });
  await expect(codes.getByRole("listitem")).toHaveCount(10);
  const [recoveryCode] = await codes.getByRole("listitem").allTextContents();
  // Not before they say that the codes are kept.
  await expect(drawer.getByRole("button", { name: "Done" })).toBeDisabled();
  await drawer.getByRole("checkbox").check();
  await drawer.getByRole("button", { name: "Done" }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText("10 recovery codes left")).toBeVisible();

  // A code of the app, after a wrong one.
  await page.getByRole("button", { name: "Logout" }).click();
  await page.waitForURL(/\/login/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Code of the app").fill("000000");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "The code is not correct" }),
  ).toBeVisible();
  await page.getByLabel("Code of the app").fill(phoneCode(secret));
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/account");
  await page.getByRole("button", { name: "Logout" }).click();
  await page.waitForURL(/\/login/);

  // Without the phone.
  await signIn(page, email, "/account", recoveryCode);
  await expect(page.getByText("9 recovery codes left")).toBeVisible();
  await page.getByRole("button", { name: "Turn off" }).click();
  await drawer.getByLabel("Current password").fill(password);
  await drawer.getByLabel("Code of the app").fill(phoneCode(secret, 1));
  await drawer.getByRole("button", { name: "Turn off" }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText("Two-factor off")).toBeVisible();
});

test("a company asks its members for a second factor", async ({
  page,
  request,
}) => {
  const workspace = await createWorkspace(request);
  await workspace.verifyEmail();
  const member = await addMember(workspace, "USER");
  await signIn(page, workspace.email, "/settings");
  const security = page.getByRole("region", { name: "Security of the team" });
  await expect(security).toContainText("2 members have not turned it on yet.");
  await security
    .getByRole("button", { name: "Ask for two-factor authentication" })
    .click();
  await security.getByRole("button", { name: "Ask for it" }).click();
  await expect(
    page.getByText(
      "Turn on two-factor authentication for your own account first",
    ),
  ).toBeVisible();

  // It closes the other sessions of the account.
  const [recoveryCode] = await workspace.turnOnTwoFactor();
  await page.getByRole("link", { name: "Dashboard" }).click();
  await page.waitForURL(/\/login/);
  await signIn(page, workspace.email, "/settings", recoveryCode);
  await security
    .getByRole("button", { name: "Ask for two-factor authentication" })
    .click();
  await security.getByRole("button", { name: "Ask for it" }).click();
  await expect(security).toContainText("1 member has not turned it on yet.");
  await page.getByRole("button", { name: "Logout" }).click();
  await page.waitForURL(/\/login/);

  await signIn(page, member, "/customers");
  await expect(
    page.getByRole("heading", { name: "Turn on two-factor authentication" }),
  ).toBeVisible();
  await expect(page.getByText(workspace.customer.email)).toHaveCount(0);
  await page.getByRole("link", { name: "Open my account" }).click();
  await expect(
    page.getByRole("button", { name: "Turn on two-factor authentication" }),
  ).toBeVisible();
});

test("the internal administration waits for the second factor", async ({
  page,
  request,
}) => {
  const staff = await createWorkspace(request);
  const [code] = await makeStaff(staff);
  await signIn(page, staff.email, "/platform/workspaces", code);
  await expect(
    page.getByRole("heading", { level: 1, name: "Companies" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Search" })).toBeVisible();
});

test("each role sees its pages and its buttons", async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const workspace = await createWorkspace(request);
  const invoice = `/invoices/${await firstInvoice(workspace)}`;
  const accountant = await addMember(workspace, "ACCOUNTANT");
  const support = await addMember(workspace, "SUPPORT");

  // The accountant reads, and exports.
  await signIn(page, accountant, "/accounting");
  await expect(account(page)).toContainText("Accountant");
  await expect(page.getByRole("link", { name: "Reports" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Team" })).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1, name: "Accounting" }),
  ).toBeVisible();
  await expect(page.getByText("Access required")).toHaveCount(0);
  await page.goto("/invoices");
  await expect(page.getByRole("button", { name: "Export" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create invoice" }),
  ).toHaveCount(0);
  await page.goto(invoice);
  await expect(
    page.getByRole("button", { name: "Download PDF" }),
  ).toBeVisible();
  await expect(page.getByText("Invoice operations")).toHaveCount(0);

  // The support contacts the customers, without the figures of the company.
  const other = await (
    await browser.newContext({ storageState: "./tests/e2e/english.json" })
  ).newPage();
  const refused: string[] = [];
  other.on("response", (response) => {
    if (response.status() === 403) {
      refused.push(response.url());
    }
  });
  await signIn(other, support, "/dashboard");
  await expect(other.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(other.getByRole("link", { name: "Reports" })).toHaveCount(0);
  await other.goto(invoice);
  await expect(
    other.getByRole("button", { name: "Send invoice email" }),
  ).toBeVisible();
  await expect(other.getByText("Invoice operations")).toHaveCount(0);
  await other.goto(`/customers/${workspace.customer.id}`);
  await expect(
    other.getByRole("button", { name: "Edit customer" }),
  ).toBeVisible();
  await expect(
    other.getByRole("button", { name: "Delete customer" }),
  ).toHaveCount(0);
  for (const path of ["/settings", "/subscriptions", "/payments", "/plans"]) {
    await other.goto(path);
    await expect(account(other)).toContainText("Customer support");
    await other.waitForLoadState("networkidle");
  }
  // No page asks for what this role cannot read.
  expect(refused).toEqual([]);
  await other.goto("/reports");
  await expect(
    other.getByRole("heading", { name: "Access required" }),
  ).toBeVisible();

  // One right more, from the page of the team.
  await page.getByRole("button", { name: "Logout" }).click();
  await page.waitForURL(/\/login/);
  await signIn(page, workspace.email, "/team");
  await page
    .getByRole("article")
    .filter({ hasText: support })
    .getByRole("button", { name: "Change the access" })
    .click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByLabel("Role")).toHaveValue("SUPPORT");
  await drawer
    .getByRole("checkbox", { name: "See the figures of the company" })
    .check();
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(drawer).toHaveCount(0);
  await expect(
    page.getByText("Also allowed: See the figures of the company"),
  ).toBeVisible();
  await other.reload();
  await expect(other.getByRole("link", { name: "Reports" })).toBeVisible();
  await expect(
    other.getByRole("heading", { name: "Access required" }),
  ).toHaveCount(0);
  await other.context().close();
});

test("somebody joins a second company, then goes from one to the other", async ({
  page,
  playwright,
  request,
}) => {
  test.setTimeout(60_000);
  const mine = await createWorkspace(request, "en", "My first company");
  const otherRequest = await playwright.request.newContext();
  const theirs = await createWorkspace(otherRequest, "en", "The other company");
  await theirs.verifyEmail();
  await theirs.create("/team/invitations", {
    email: mine.email,
    role: "BILLING",
  });

  // Signed in with another account, then with the invited one.
  await signIn(page, theirs.email, "/dashboard");
  await page.goto(await receivedLink(mine.email, "accept-invitation"));
  await page
    .getByRole("button", { name: "Sign in with the other account" })
    .click();
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByLabel("Email").fill(mine.email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Join the workspace" }).click();
  await page.waitForURL("**/dashboard");
  await expect(topbar(page)).toContainText("The other company");
  await expect(account(page)).toContainText("Billing");

  await page.getByRole("link", { name: "Customers" }).click();
  await expect(page.getByText(theirs.customer.email)).toBeVisible();
  await expect(page.getByText(mine.customer.email)).toHaveCount(0);

  // The other tab follows, instead of mixing the two companies.
  const otherTab = await page.context().newPage();
  await otherTab.goto("/customers");
  await expect(otherTab.getByText(theirs.customer.email)).toBeVisible();

  await page.getByRole("button", { name: "My companies" }).click();
  await page.getByRole("button", { name: "Open My first company" }).click();
  await page.waitForURL("**/dashboard");
  await expect(topbar(page)).toContainText("My first company");
  await page.getByRole("link", { name: "Customers" }).click();
  await expect(page.getByText(mine.customer.email)).toBeVisible();
  await expect(page.getByText(theirs.customer.email)).toHaveCount(0);

  await otherTab.getByRole("link", { name: "Products" }).click();
  await otherTab.waitForURL("**/dashboard");
  await expect(topbar(otherTab)).toContainText("My first company");
  await otherRequest.dispose();
});

test("an owner adds a company, and its journal names who did what", async ({
  page,
  request,
}) => {
  const { email, verifyEmail } = await createWorkspace(request);
  await verifyEmail();
  await signIn(page, email, "/customers");
  await page.getByRole("button", { name: "My companies" }).click();
  await page.getByRole("button", { name: "Add a company" }).click();
  await page.getByLabel("Company name").fill("A second company");
  await page.getByLabel("I accept the terms of service").check();
  await page.getByRole("button", { name: "Add the company" }).click();
  await page.waitForURL("**/dashboard");
  await expect(topbar(page)).toContainText("A second company");

  await page.getByRole("link", { name: "Audit Logs" }).click();
  const entry = page.getByRole("article").filter({ hasText: "Company added" });
  await expect(entry).toContainText(email);
  await page.getByRole("searchbox", { name: "Actor" }).fill("nobody@");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(
    page.getByText("No audit logs match the current filters."),
  ).toBeVisible();
  const today = new Date().toLocaleDateString("en-CA");
  await page.goto(`/audit-logs?actor=${email}&from=${today}&to=${today}`);
  await expect(entry).toBeVisible();
});

async function addMember(
  { create, email }: Awaited<ReturnType<typeof createWorkspace>>,
  role: string,
): Promise<string> {
  const member = `${role.toLowerCase()}_${email}`;
  await create("/team/members", { email: member, password, role });
  // Its own cookies: signing in ends the session that the request has.
  const context = await requests.newContext();
  await chooseEnglish(context, { email: member, password });
  await context.dispose();

  return member;
}

async function firstInvoice({
  get,
  subscribe,
}: Awaited<ReturnType<typeof createWorkspace>>): Promise<number> {
  await subscribe(new Date());
  const { data } = await get("/invoices");
  return data[0].id;
}
