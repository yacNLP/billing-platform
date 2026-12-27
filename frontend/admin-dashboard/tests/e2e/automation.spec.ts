import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { createWorkspace, daysAgo, signIn } from "./workspace";

test("an admin imports customers after a dry run, and exports them", async ({
  page,
  request,
}) => {
  const { email } = await createWorkspace(request);
  await signIn(page, email, "/customers");
  await page.getByRole("button", { name: "Import" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel("CSV file").setInputFiles({
    name: "clients.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `Nom;Email;Ville;Couleur\nÉpicerie Zoé;zoe-${email};Lyon;bleu\nSans adresse;;Paris;vert\n`,
    ),
  });
  await expect(drawer.getByText("Ignored columns: Couleur")).toBeVisible();
  await expect(drawer.getByText(/^Line 3: /)).toBeVisible();
  await drawer.getByRole("button", { name: "Import 1 customer" }).click();
  await expect(page.getByText("1 customer imported.")).toBeVisible();
  await expect(page.getByText("Épicerie Zoé").first()).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { exact: true, name: "Export" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.csv$/);
  expect(await readFile(await file.path(), "utf8")).toContain("Épicerie Zoé");
});

test("the filtered invoices of a period are exported", async ({
  page,
  request,
}) => {
  const { email, subscribe } = await createWorkspace(request);
  await subscribe(daysAgo(3));
  await signIn(page, email, "/invoices?status=PAID");
  const exportInvoices = async () => {
    await page.getByRole("button", { exact: true, name: "Export" }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download the CSV file" }).click();
    return readFile(await (await download).path(), "utf8");
  };

  expect((await exportInvoices()).trim().split("\n")).toHaveLength(1);
  await page.goto("/invoices");
  expect((await exportInvoices()).trim().split("\n")).toHaveLength(2);
});

test("a form stays open when its list finishes loading", async ({
  page,
  request,
}) => {
  const { email } = await createWorkspace(request);
  let answer = () => {};
  const asked = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/invoices\?.*pageSize=/, async (route) => {
    await asked;
    await route.continue();
  });
  await signIn(page, email, "/invoices");
  await expect(page.getByText("Loading invoices...")).toBeVisible();
  await page.getByRole("button", { exact: true, name: "Export" }).click();
  await page.getByLabel("From").fill("2026-01-01");
  answer();

  await expect(page.getByText("Loading invoices...")).toBeHidden();
  await expect(page.getByLabel("From")).toHaveValue("2026-01-01");
});

test("an admin chooses the reminders, then runs their job", async ({
  page,
  request,
}) => {
  const { email } = await createWorkspace(request);
  await signIn(page, email, "/settings");
  await page.getByRole("button", { name: "Edit settings" }).click();
  await page.getByLabel("7 days after").check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Verify your email address first")).toBeVisible();

  await page.goto("/admin-jobs");
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Send reminders" }) })
    .last();
  await card.getByRole("button", { name: "Run job" }).click();
  await card.getByRole("button", { name: "Confirm run" }).click();
  await expect(page.getByText("Job completed.")).toBeVisible();
  const journal = page.getByRole("region", { name: "Journal" });
  await expect(journal.getByRole("listitem")).toHaveCount(1);
  await expect(journal.getByText("By an admin")).toBeVisible();
});

test("a customer without debts is anonymized", async ({ page, request }) => {
  const { create, email } = await createWorkspace(request);
  const customer = await create("/customers", {
    name: "Jeanne Durand",
    email: `jeanne-${email}`,
  });
  await signIn(page, email, `/customers/${customer.id}`);
  await page.getByRole("button", { name: "Anonymize" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel("Email of the customer").fill("other@example.com");
  await drawer.getByRole("button", { name: "Anonymize for good" }).click();
  await expect(drawer.getByRole("alert")).toContainText("does not match");
  await drawer.getByLabel("Email of the customer").fill(customer.email);
  await drawer.getByRole("button", { name: "Anonymize for good" }).click();
  await expect(page.getByText("Customer anonymized.")).toBeVisible();
  await expect(page.getByText("Jeanne Durand")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit customer" })).toHaveCount(
    0,
  );
});

test("a closed workspace signs everybody out", async ({ page, request }) => {
  const { email } = await createWorkspace(request);
  await signIn(page, email, "/settings");
  await page.getByRole("button", { name: "Close the workspace" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel("Name of the company").fill("Suspension workspace");
  await drawer.getByLabel("Your password").fill("password123");
  await drawer.getByRole("button", { name: "Close the workspace" }).click();
  await page.waitForURL("**/login**");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});
