import { expect, test } from "@playwright/test";

import { createWorkspace, signIn } from "./workspace";

test("a company chooses its numbers, then changes them with a reason", async ({
  page,
  request,
}) => {
  const { email, get, subscribe } = await createWorkspace(request);
  const year = new Date().getUTCFullYear();
  await signIn(page, email, "/settings");
  const card = page.getByRole("region", { name: "Numbering" });
  await expect(card.getByText(/Next number: INV-\d+-000001/)).toBeVisible();

  await card.getByRole("button", { name: "Change the invoice" }).click();
  const drawer = page.getByRole("dialog");
  const preview = drawer.getByRole("status");
  await expect(preview).toContainText(`FA-${year}-0001, FA-${year}-0002`);

  // Refused while typing, before anything is saved.
  await drawer.getByLabel("Prefix").fill("FA-2026-");
  await expect(preview).toContainText("Do not write the year in the prefix");
  await drawer.getByLabel("Prefix").fill("web/");
  await drawer.getByLabel("Number of digits").selectOption("5");
  await drawer.getByLabel("Next number").fill("148");
  await expect(preview).toContainText(`WEB/${year}-00148, WEB/${year}-00149`);
  await expect(preview).toContainText(`next year: WEB/${year + 1}-00001`);
  await drawer.getByRole("button", { name: "Use these numbers" }).click();
  await expect(drawer).toHaveCount(0);
  await expect(card).toContainText(`WEB/${year}-00148`);

  await subscribe(new Date());
  const { data } = await get("/invoices");
  expect(data[0].invoiceNumber).toBe(`WEB/${year}-00148`);

  // Used now: another series only, and a reason that is kept.
  await page.reload();
  await card.getByRole("button", { name: "Change the invoice" }).click();
  await expect(drawer).toContainText(
    `The current numbering ends with WEB/${year}-00148`,
  );
  await drawer.getByLabel("Prefix").fill("WEB-");
  await expect(preview).toContainText("already used by your invoices");
  await drawer.getByLabel("Prefix").fill("FAC-");
  await expect(preview).toContainText(`FAC-${year}-0001`);
  await drawer.getByLabel("Reason of the change").fill("New activity");
  await drawer.getByRole("button", { name: "Use these numbers" }).click();
  await expect(drawer).toHaveCount(0);
  await card.getByText("History of the numbering").click();
  await expect(card.getByRole("listitem")).toHaveCount(2);
  await expect(card).toContainText("Reason: New activity");
  await expect(card).toContainText(
    `From WEB/${year}-00148 to WEB/${year}-00148`,
  );
});
