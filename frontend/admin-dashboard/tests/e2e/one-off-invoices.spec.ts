import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { createWorkspace, pick, signIn } from "./workspace";

test("a one-off invoice is drafted, previewed, then issued", async ({
  page,
  request,
}) => {
  const { customer, email, get, product } = await createWorkspace(request);
  await signIn(page, email, "/invoices");
  await page.getByRole("button", { name: "One-off invoice" }).click();
  const form = page.getByRole("dialog");

  await pick(page, "Customer *", customer.name);
  await pick(page, "Add a line from a product", product.name);
  await expect(form.getByLabel("Description of line 1 *")).toHaveValue(
    product.name,
  );
  await form.getByLabel("Description of line 1 *").fill("Site internet");
  await form.getByLabel("Unit price excl. VAT *").fill("2000");
  await form.getByLabel(/^Payment terms or reference/).fill("Commande 42");
  await expect(form.getByLabel("Totals")).toContainText("2000.00 EUR");
  await form.getByRole("button", { name: "Save draft" }).click();
  await expect(form).toHaveCount(0);

  const drafts = page.getByRole("region", { name: "Drafts (1)" });
  await expect(drafts).toContainText("2000.00 EUR");
  expect((await get("/invoices")).total).toBe(0);
  await drafts.getByRole("button", { name: "Open draft" }).click();
  await expect(form.getByLabel("Unit price excl. VAT *")).toHaveValue(
    "2000.00",
  );

  const download = page.waitForEvent("download");
  await form.getByRole("button", { name: "Preview the PDF" }).click();
  const file = await readFile(await (await download).path());
  expect(file.subarray(0, 4).toString()).toBe("%PDF");
  expect((await get("/invoices")).total).toBe(0);

  await form.getByLabel("Quantity *").fill("2");
  await form.getByRole("button", { name: "Issue the invoice" }).click();
  await expect(form.getByText("Issue this invoice for good?")).toBeVisible();
  await form.getByRole("button", { name: "Issue the invoice" }).click();

  await expect(page).toHaveURL(/\/invoices\/\d+$/);
  await expect(page.getByText("None: one-off invoice")).toBeVisible();
  await expect(page.getByText("4000.00 EUR").first()).toBeVisible();
  expect(await get("/invoice-drafts")).toEqual([]);

  await page.goto("/invoices");
  await expect(
    page.getByRole("main").getByText("One-off invoice", { exact: true }).last(),
  ).toBeVisible();
});

test("a refused one-off invoice stays a draft", async ({ page, request }) => {
  const { customer, email, get } = await createWorkspace(
    request,
    "en",
    "New company",
    false,
  );
  await signIn(page, email, "/invoices");
  await page.getByRole("button", { name: "One-off invoice" }).click();
  const form = page.getByRole("dialog");
  await pick(page, "Customer *", customer.name);
  await expect(form.getByText("no invoice can be issued yet")).toBeVisible();
  await form.getByLabel("Description of line 1 *").fill("Installation");
  await form.getByLabel("Unit price *").fill("150");
  await form.getByRole("button", { name: "Issue the invoice" }).click();
  await form.getByRole("button", { name: "Issue the invoice" }).click();

  await expect(form.getByRole("alert")).toContainText(
    "No invoice can be issued before the settings are complete",
  );
  await expect(form.getByLabel("Description of line 1 *")).toHaveValue(
    "Installation",
  );
  expect(await get("/invoice-drafts")).toHaveLength(1);
});
