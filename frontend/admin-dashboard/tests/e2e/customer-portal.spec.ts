import { expect, type Page, test } from "@playwright/test";

import { receivedLink, receivedPortalLink } from "./mailbox";
import { createWorkspace, daysAgo, signIn } from "./workspace";

const isPhone = { width: 375, height: 800 };

/** Verifies the address of the admin, which the portal asks for, and signs in. */
async function signInVerified(page: Page, email: string) {
  await page.goto(await receivedLink(email, "verify-email"));
  await page.getByRole("button", { name: "Confirm my address" }).click();
  await expect(
    page.getByRole("heading", { name: "Address confirmed" }),
  ).toBeVisible();
  await signIn(page, email, "/settings");
}

/** From the settings, then goes to the page of a customer. */
async function openPortal(page: Page, customerId: number): Promise<string> {
  await page.getByRole("button", { name: "Edit settings" }).click();
  await page.getByLabel("Open the portal to the customers").check();
  await page.getByLabel("Let the customers end their subscriptions").check();
  await page.getByRole("button", { name: "Save settings" }).click();
  const address = await page
    .getByRole("textbox", { name: "Address of the portal" })
    .inputValue();
  await page.goto(`/customers/${customerId}`);

  return address;
}

/** The admin sends it, and the customer reads their email. */
async function sendLink(page: Page, recipient: string): Promise<string> {
  await page.getByRole("button", { name: "Send a link" }).click();
  await expect(page.getByText(`Link sent to ${recipient}.`)).toBeVisible();
  return receivedPortalLink(recipient);
}

async function openLink(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole("button", { name: "Open my customer area" }).click();
  await expect(
    page.getByRole("heading", { name: "What remains to pay" }),
  ).toBeVisible();
}

const open = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("link", { name }).click();

test("a customer follows their invoices, corrects their address and ends their subscription", async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const { customer, email, patch, subscribe } = await createWorkspace(request);
  await patch(`/customers/${customer.id}`, { country: "FR", locale: "en" });
  const { id } = await subscribe(daysAgo(3));
  await signInVerified(page, email);
  const address = await openPortal(page, customer.id);
  const link = await sendLink(page, customer.email);

  // Another browser: the customer has no account in the dashboard.
  const context = await browser.newContext({ viewport: isPhone });
  const portal = await context.newPage();
  await openLink(portal, link);
  expect(portal.url()).toBe(address);
  await expect(
    portal.getByRole("heading", { name: "Customer", exact: true }),
  ).toBeVisible();
  await expect(portal.getByText("On 1 invoice")).toBeVisible();

  await open(portal, "Invoices");
  const download = portal.waitForEvent("download");
  await portal.getByRole("button", { name: /^Download / }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await portal.getByRole("link", { name: /^INV/ }).click();
  await expect(
    portal.getByText("This invoice cannot be paid online."),
  ).toBeVisible();

  await open(portal, "My details");
  await portal.getByRole("button", { name: "Edit my address" }).click();
  await portal.getByLabel("Address line 1").fill("5 rue des Lilas");
  await portal.getByLabel("Postal code").fill("69003");
  await portal.getByLabel("City").fill("Lyon");
  await portal.getByRole("button", { name: "Save" }).click();
  await expect(
    portal.getByText("5 rue des Lilas, 69003 Lyon, France"),
  ).toBeVisible();

  await open(portal, "Subscriptions");
  await portal.getByRole("button", { name: "End my subscription" }).click();
  await portal.getByRole("button", { name: "End my subscription" }).click();
  await expect(portal.getByText(/ends on .+ and will not renew/)).toBeVisible();
  await portal.getByRole("button", { name: "Keep my subscription" }).click();
  await expect(portal.getByText("Your subscription goes on.")).toBeVisible();
  await portal.getByRole("button", { name: "End my subscription" }).click();
  await portal.getByRole("button", { name: "End my subscription" }).click();
  await expect(portal.getByText(/ends on .+ and will not renew/)).toBeVisible();
  // Nothing is wider than the screen of a phone.
  expect(
    await portal.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(isPhone.width);

  // The company sees it, and takes the access back.
  await page.goto(`/subscriptions/${id}`);
  await expect(page.getByText("Ended by the customer")).toBeVisible();
  await page.goto("/revenue-actions");
  await expect(
    page.getByText(`Customer canceled subscription #${id}`),
  ).toBeVisible();
  await page.goto(`/customers/${customer.id}`);
  await expect(page.getByText(/Signed in since/)).toBeVisible();
  await page.getByRole("button", { name: "Remove the access" }).click();
  await page.getByRole("button", { name: "Remove the access" }).click();
  await expect(page.getByText("This customer has no access.")).toBeVisible();
  await open(portal, "Payments");
  await expect(
    portal.getByRole("button", { name: "Send me a link" }),
  ).toBeVisible();
  await context.close();
});

test("a customer pays, saves a card, and signs out", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const { customer, email, patch, subscribe } = await createWorkspace(request);
  await patch(`/customers/${customer.id}`, { locale: "en" });
  await subscribe(daysAgo(3));
  await signInVerified(page, email);
  await page.getByRole("button", { name: "Connect Stripe" }).click();
  await page.getByRole("link", { name: "Complete the account" }).click();
  await expect(
    page.getByText("Your customers can pay online, and Stripe pays"),
  ).toBeVisible();
  const address = await openPortal(page, customer.id);
  await openLink(page, await sendLink(page, customer.email));

  await open(page, "Invoices");
  await page.getByRole("link", { name: /^INV/ }).click();
  await page.getByRole("button", { name: /^Pay .*10/ }).click();
  await page.getByRole("link", { name: "Pay by card" }).click();
  await expect(page.getByText("This invoice is paid.")).toBeVisible();
  await open(page, "Payments");
  await expect(page.getByText("Went through")).toBeVisible();
  await open(page, "Overview");
  await expect(page.getByText("Everything is paid.")).toBeVisible();

  await open(page, "My details");
  const save = page.getByRole("button", { name: "Save a payment method" });
  await expect(save).toBeDisabled();
  await page.getByRole("checkbox", { name: /^I allow/ }).check();
  await save.click();
  await page.getByRole("link", { name: "Give a card" }).click();
  await expect(page.getByText("automatically with visa 4242")).toBeVisible();
  await page
    .getByRole("button", { name: "Stop the automatic payments" })
    .click();
  await page
    .getByRole("button", { name: "Stop the automatic payments" })
    .click();
  await expect(page.getByText("You pay each invoice yourself.")).toBeVisible();

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Send me a link" }),
  ).toBeVisible();
  // The session of the dashboard, in the same browser, is another one.
  await page.goto(`/customers/${customer.id}`);
  await expect(page.getByRole("button", { name: "Send a link" })).toBeVisible();
  await page.goto(address);
  await expect(
    page.getByRole("button", { name: "Send me a link" }),
  ).toBeVisible();
});

test("the portal of a company tells nothing to those who are not its customers", async ({
  browser,
  page,
  playwright,
  request,
}) => {
  test.setTimeout(60_000);
  const first = await createWorkspace(request);
  await first.patch(`/customers/${first.customer.id}`, { locale: "en" });
  // Not the cookies of the first one.
  const visitor = await playwright.request.newContext();
  const second = await createWorkspace(visitor);
  await visitor.dispose();
  const context = await browser.newContext();
  const admin = await context.newPage();
  await signInVerified(admin, second.email);
  const otherAddress = await openPortal(admin, second.customer.id);
  await context.close();
  await signInVerified(page, first.email);
  await openPortal(page, first.customer.id);
  const link = await sendLink(page, first.customer.email);
  await openLink(page, link);

  // Signed in to the first company only.
  await page.goto(otherAddress);
  await page.getByLabel("Email").fill("nobody@example.com");
  await page.getByRole("button", { name: "Send me a link" }).click();
  await expect(
    page.getByText("If nobody@example.com is the address"),
  ).toBeVisible();

  // A link works once.
  await page.goto("about:blank");
  await page.goto(link);
  await page.getByRole("button", { name: "Open my customer area" }).click();
  await expect(
    page.getByText("This link has expired or was already used"),
  ).toBeVisible();

  await page.goto("/portal/00000000000000000000000000000000");
  await expect(
    page.getByText("This customer area does not exist"),
  ).toBeVisible();
});
