import { expect, test } from "@playwright/test";

import { receivedLink } from "./mailbox";
import { createWorkspace, signIn } from "./workspace";

const password = "password123";

test("a new workspace verifies its address, then invites a colleague", async ({
  browser,
  page,
}) => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const owner = `owner_${suffix}@example.com`;
  const guest = `guest_${suffix}@example.com`;

  await page.goto("/signup");
  await page.getByLabel("Company name").fill("Atelier Zoé");
  await page.getByLabel("Your name").fill("Zoé Martin");
  await page.getByLabel("Admin email").fill(owner);
  await page.getByLabel("Password").fill(password);
  // The browser stops on the terms.
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(/signup/);
  await page.getByLabel("I accept the terms of service").check();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL("**/dashboard");
  await expect(page.getByRole("link", { name: "My account" })).toContainText(
    "Zoé Martin",
  );

  // Not before the address is verified.
  const banner = page.getByRole("status").filter({ hasText: owner });
  await expect(banner).toBeVisible();
  await page.goto("/team");
  await page.getByRole("button", { name: "Invite a member" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel("Email").fill(guest);
  await drawer.getByRole("button", { name: "Invite" }).click();
  await expect(drawer.getByRole("alert")).toHaveText(
    "Verify your email address first",
  );

  await page.goto(await receivedLink(owner, "verify-email"));
  await page.getByRole("button", { name: "Confirm my address" }).click();
  await page.getByRole("link", { name: "Open RevenueOps" }).click();
  await page.waitForURL("**/dashboard");
  await expect(page.getByRole("banner")).toContainText("Atelier Zoé");
  await expect(banner).toHaveCount(0);

  await page.getByRole("link", { name: "Team" }).click();
  await page.getByRole("button", { name: "Invite a member" }).click();
  await drawer.getByLabel("Email").fill(guest);
  await drawer.getByRole("button", { name: "Invite" }).click();
  await expect(drawer).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Pending invitations" }),
  ).toContainText(guest);

  const guestContext = await browser.newContext();
  const guestPage = await guestContext.newPage();
  await guestPage.goto(await receivedLink(guest, "accept-invitation"));
  await expect(
    guestPage.getByRole("heading", { name: "Join Atelier Zoé" }),
  ).toBeVisible();
  await guestPage.getByLabel("Your name").fill("Ana");
  await guestPage.getByLabel("Password").fill(password);
  await guestPage.getByRole("button", { name: "Join the workspace" }).click();
  await guestPage.waitForURL("**/dashboard");
  await expect(
    guestPage.getByRole("link", { name: "My account" }),
  ).toContainText("Read-only");
  await guestContext.close();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Ana" })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Pending invitations" }),
  ).toHaveCount(0);
});

test("an invitation can be revoked", async ({ page, request }) => {
  const workspace = await createWorkspace(request);
  await page.goto(await receivedLink(workspace.email, "verify-email"));
  await page.getByRole("button", { name: "Confirm my address" }).click();
  await expect(
    page.getByRole("heading", { name: "Address confirmed" }),
  ).toBeVisible();
  const guest = `revoked_${workspace.email}`;
  await workspace.create("/team/invitations", { email: guest, role: "ADMIN" });

  await signIn(page, workspace.email, "/team");
  const invitations = page.getByRole("region", { name: "Pending invitations" });
  await invitations.getByRole("button", { name: "Revoke" }).click();
  await invitations.getByRole("button", { name: "Confirm" }).click();
  await expect(invitations).toHaveCount(0);

  await page.goto(await receivedLink(guest, "accept-invitation"));
  await expect(
    page.getByRole("heading", { name: "Invitation unavailable" }),
  ).toBeVisible();
});

test("a new password closes the other sessions, not this one", async ({
  browser,
  page,
  request,
}) => {
  const { email } = await createWorkspace(request);
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await signIn(other, email, "/products");
  await signIn(page, email, "/account");

  await page.getByRole("button", { name: "Change password" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel("Current password").fill("not-the-password");
  await drawer.getByLabel("New password").fill("another-password");
  await drawer.getByRole("button", { name: "Change password" }).click();
  await expect(drawer.getByRole("alert")).toHaveText(
    "The current password is not correct",
  );
  // What was typed is still there.
  await expect(drawer.getByLabel("New password")).toHaveValue(
    "another-password",
  );
  await drawer.getByLabel("Current password").fill(password);
  await drawer.getByRole("button", { name: "Change password" }).click();
  await expect(drawer).toHaveCount(0);

  await other.getByRole("link", { name: "Customers" }).click();
  await expect(other).toHaveURL(/\/login\?next=%2Fcustomers$/);
  await otherContext.close();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Sessions" })).toBeVisible();
});

test("the user closes a session, and edits their profile", async ({
  browser,
  page,
  request,
}) => {
  const { email } = await createWorkspace(request);
  const otherContext = await browser.newContext({
    userAgent: "Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/140.0",
  });
  const other = await otherContext.newPage();
  await signIn(other, email, "/products");
  await signIn(page, email, "/account");

  await page
    .getByRole("listitem")
    .filter({ hasText: "Firefox on Windows" })
    .getByRole("button", { name: "Close" })
    .click();
  await expect(page.getByText("Firefox on Windows")).toHaveCount(0);
  await other.reload();
  await expect(other).toHaveURL(/\/login\?next=%2Fproducts$/);
  await otherContext.close();

  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Ana Lopez");
  await page
    .getByRole("dialog")
    .getByLabel("Language of the emails you receive")
    .selectOption("en");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "My account" })).toContainText(
    "Ana Lopez",
  );
  await expect(page.getByText("English", { exact: true })).toBeVisible();
});

test("the address changes once the link of the new one is opened", async ({
  page,
  request,
}) => {
  const { email } = await createWorkspace(request);
  const next = `new_${email}`;
  // The link of the sign up is still recent: opening it allows another one.
  await page.goto(await receivedLink(email, "verify-email"));
  await page.getByRole("button", { name: "Confirm my address" }).click();
  await expect(
    page.getByRole("heading", { name: "Address confirmed" }),
  ).toBeVisible();

  await signIn(page, email, "/account");
  await page.getByRole("button", { name: "Change email" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel("New email").fill(next);
  await drawer.getByLabel("Current password").fill(password);
  await drawer.getByRole("button", { name: "Change email" }).click();
  await expect(
    page.getByRole("button", { name: "Send it again" }),
  ).toBeVisible();

  await page.goto(await receivedLink(next, "verify-email"));
  await page.getByRole("button", { name: "Confirm my address" }).click();
  await page.getByRole("link", { name: "Open RevenueOps" }).click();
  await page.goto("/account");
  await expect(
    page.getByRole("definition").filter({ hasText: next }),
  ).toHaveCount(1);
});

test("an invoice shows the emails sent, and downloads its PDF", async ({
  page,
  request,
}) => {
  const workspace = await createWorkspace(request);
  const subscription = await workspace.subscribe(new Date());
  const { data } = await workspace.get(
    `/invoices?subscriptionId=${subscription.id}`,
  );
  await page.goto(await receivedLink(workspace.email, "verify-email"));
  await page.getByRole("button", { name: "Confirm my address" }).click();
  await expect(
    page.getByRole("heading", { name: "Address confirmed" }),
  ).toBeVisible();

  await signIn(page, workspace.email, `/invoices/${data[0].id}`);
  await page.getByRole("button", { name: "Send invoice email" }).click();
  await expect(page.getByText(/^Sent · /)).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  expect((await download).suggestedFilename()).toBe(
    `${data[0].invoiceNumber}.pdf`,
  );
});
