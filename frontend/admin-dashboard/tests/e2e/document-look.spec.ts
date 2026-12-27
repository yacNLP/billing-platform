import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { createWorkspace, daysAgo, signIn } from "./workspace";

const logo = join(
  __dirname,
  "../../../../backend/billing-service/test/fixtures/logo.png",
);

test("a company gives its look to its next invoices", async ({
  page,
  request,
}) => {
  const { email, get, subscribe } = await createWorkspace(request);
  await signIn(page, email, "/settings");
  const card = page.getByRole("region", { name: "Look of the invoices" });
  await expect(card).toContainText("No logo");
  await card.getByRole("button", { name: "Customize the invoices" }).click();
  const drawer = page.getByRole("dialog");

  await drawer.getByLabel("Logo").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from("<svg/>"),
  });
  await expect(drawer.getByRole("alert")).toContainText(
    "must be a PNG or JPEG picture",
  );
  await drawer.getByLabel("Logo").setInputFiles(logo);
  const picture = drawer.getByRole("img", { name: "Logo of the company" });
  await expect(picture).toBeVisible();
  expect(
    await picture.evaluate((image: HTMLImageElement) => image.naturalWidth),
  ).toBe(320);

  // A color that nobody could read is refused, and the form stays.
  await drawer.getByLabel("Payment conditions").fill("30% on order");
  await drawer.getByLabel("Another color").fill("#fde047");
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer.getByRole("alert")).toContainText("choose a darker one");
  await drawer.getByText("Blue", { exact: true }).click();

  const preview = page.waitForResponse(/document-look\/preview$/);
  const tab = page.waitForEvent("popup");
  await drawer.getByRole("button", { name: "Preview an invoice" }).click();
  expect((await preview).headers()["content-type"]).toBe("application/pdf");
  await (await tab).close();
  expect((await get("/invoices")).total).toBe(0);

  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(card).toContainText("Blue");
  await expect(
    card.getByRole("img", { name: "Logo of the company" }),
  ).toBeVisible();

  await subscribe(daysAgo(1));
  const { data } = await get("/invoices");
  const { snapshot } = await get(`/invoices/${data[0].id}`);
  expect(snapshot.look).toMatchObject({
    accentColor: "#1d4ed8",
    paymentTerms: "30% on order",
  });
});

test("the form fits a phone", async ({ page, request }) => {
  const { email } = await createWorkspace(request);
  await signIn(page, email, "/settings");
  await page.setViewportSize({ width: 390, height: 844 });
  const card = page.getByRole("region", { name: "Look of the invoices" });
  await card.getByRole("button", { name: "Customize the invoices" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByLabel("Additional mentions")).toBeVisible();
  // Nothing goes out of a phone.
  expect(
    await drawer.evaluate((panel) => panel.scrollWidth - panel.clientWidth),
  ).toBeLessThanOrEqual(0);
});
