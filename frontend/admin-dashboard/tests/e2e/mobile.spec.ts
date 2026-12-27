import { expect, test } from "@playwright/test";

import { createWorkspace, daysAgo, signIn } from "./workspace";

test.use({ viewport: { width: 375, height: 812 } });

test("every page fits a phone, with a menu that folds", async ({
  page,
  request,
}) => {
  test.slow();
  const { customer, email, plan, product, subscribe } =
    await createWorkspace(request);
  const { id } = await subscribe(daysAgo(3));
  await signIn(page, email, "/dashboard");
  const menu = page.getByRole("navigation", { name: "Admin navigation" });
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  await menu.getByRole("link", { name: "Invoices" }).click();
  await page.waitForURL("**/invoices");
  await expect(menu).toBeHidden();

  for (const path of [
    "/dashboard",
    "/customers",
    `/customers/${customer.id}`,
    "/products",
    `/products/${product.id}`,
    "/plans",
    `/plans/${plan.id}`,
    "/subscriptions",
    `/subscriptions/${id}`,
    "/invoices",
    "/payments",
    "/revenue-actions",
    "/admin-jobs",
    "/team",
    "/audit-logs",
    "/settings",
    "/account",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const tooWide = await page.evaluate(() =>
      document.documentElement.scrollWidth <= window.innerWidth
        ? []
        : [...document.querySelectorAll("main *")]
            .filter(
              (node) => node.getBoundingClientRect().right > window.innerWidth,
            )
            .map((node) => node.outerHTML.slice(0, 160)),
    );
    expect.soft(tooWide.slice(-3), path).toEqual([]);
  }
});

test("the keyboard stays in an open drawer, then goes back", async ({
  page,
  request,
}) => {
  const { email } = await createWorkspace(request);
  await signIn(page, email, "/customers");
  const opener = page.getByRole("button", { name: "Create customer" });
  await opener.click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();

  for (let index = 0; index < 25; index += 1) {
    await page.keyboard.press("Tab");
    expect(
      await drawer.evaluate((node) => node.contains(document.activeElement)),
    ).toBe(true);
  }

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(opener).toBeFocused();
});
