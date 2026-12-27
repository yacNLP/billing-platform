import { readFile } from "node:fs/promises";

import { expect, type Locator, test } from "@playwright/test";

import { createWorkspace, daysAgo, signIn } from "./workspace";

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** The first line of the figures, under the names of the columns. */
const latest = (table: Locator) => table.locator("tbody tr").first();

test("the reports follow the subscriptions, the invoices and the payments", async ({
  page,
  request,
}) => {
  const { create, customer, email, get, subscribe } =
    await createWorkspace(request);
  const { id } = await subscribe(new Date());
  const { data: invoices } = await get(`/invoices?subscriptionId=${id}`);
  await create("/payments", {
    invoiceId: invoices[0].id,
    amount: 400,
    currency: "EUR",
    status: "SUCCESS",
    paidAt: new Date().toISOString(),
    remainingAfter: 600,
  });

  await signIn(page, email, "/reports");

  // 10 € every 10 days.
  await expect(
    page.getByRole("definition").filter({ hasText: "start of the period" }),
  ).toHaveText([/^30\.42 EUR/, /^1/]);
  const mrr = page.getByRole("table", { name: "What made the MRR move" });
  await expect(mrr.locator("tbody tr")).toHaveCount(12);
  await expect(latest(mrr)).toContainText("in progress");
  await expect(latest(mrr)).toContainText("+30.42 EUR");
  const billed = page.getByRole("table", {
    name: "Billed and collected each month",
  });
  await expect(latest(billed)).toContainText("10.00 EUR");
  await expect(latest(billed)).toContainText("4.00 EUR");
  const unpaid = page.getByRole("table", {
    name: "Unpaid invoices by customer",
  });
  await expect(latest(unpaid)).toContainText("6.00 EUR");

  // The chart says its values to the pointer and to the arrow keys.
  const chart = page.getByRole("img", { name: "Billed and collected" });
  const box = (await chart.boundingBox())!;
  await chart.hover({ position: { x: box.width - 12, y: 100 } });
  const tooltip = page.locator("p", { hasText: /^10\.00 EUR/ });
  await expect(tooltip).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(tooltip).toHaveCount(0);
  await chart.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("p", { hasText: /^0\.00 EUR/ })).toHaveCount(2);

  await page.getByLabel("Period").selectOption("24");
  await expect(mrr.locator("tbody tr")).toHaveCount(24);
  await expect(page).toHaveURL(/months=24/);

  await unpaid.getByRole("link", { name: "Customer" }).click();
  await expect(page).toHaveURL(new RegExp(`/customers/${customer.id}$`));
});

test("an admin exports the entries, and sees what changed since", async ({
  page,
  request,
}) => {
  const { create, email, get, subscribe } = await createWorkspace(request);
  const { id } = await subscribe(new Date());
  const { data: invoices } = await get(`/invoices?subscriptionId=${id}`);

  await signIn(page, email, "/accounting");
  await expect(
    page.getByText("Nothing to export in this period."),
  ).toBeVisible();

  // The accountant has their own accounts.
  await page.getByRole("button", { name: "Accounts and journals" }).click();
  await page.getByLabel("Sales account").fill("70-6");
  await page.getByRole("button", { name: "Save the accounts" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "letters or digits",
  );
  await page.getByLabel("Sales account").fill("706200");
  await page.getByRole("button", { name: "Save the accounts" }).click();
  await expect(page.getByText("Accounts saved.")).toBeVisible();

  const from = isoDay(daysAgo(1));
  const to = isoDay(new Date(Date.now() + DAY_MS));
  // The last day first: the browser refuses a start after the end.
  await page.getByLabel("To", { exact: true }).fill(to);
  await page.getByLabel("From", { exact: true }).fill(from);
  const accounts = page.getByRole("table", { name: "Totals by account" });
  await expect(accounts).toContainText("706200");
  await expect(page.getByText("1 balanced entry")).toBeVisible();

  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("button", { name: "Export for the accounting software" })
      .click(),
  ]);
  expect(file.suggestedFilename()).toBe(`ecritures-${from}-${to}.txt`);
  const lines = (await readFile(await file.path(), "utf8"))
    .trim()
    .split("\r\n");
  expect(lines).toHaveLength(3);
  expect(lines[0].split("\t")).toHaveLength(18);
  expect(lines[1]).toContain(invoices[0].invoiceNumber);
  await expect(page.getByText("Already exported on")).toBeVisible();

  await create("/payments", {
    invoiceId: invoices[0].id,
    amount: 1000,
    currency: "EUR",
    status: "SUCCESS",
    paidAt: new Date().toISOString(),
  });
  await page.reload();
  await page.getByLabel("To", { exact: true }).fill(to);
  await page.getByLabel("From", { exact: true }).fill(from);
  await expect(page.getByText("The entries changed since")).toBeVisible();

  // The first file stays as it was given.
  const [again] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("button", { name: `Download ${file.suggestedFilename()}` })
      .click(),
  ]);
  expect(await readFile(await again.path(), "utf8")).toBe(
    await readFile(await file.path(), "utf8"),
  );
});
