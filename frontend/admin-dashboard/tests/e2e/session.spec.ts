import { expect, test, type Page } from "@playwright/test";

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "admin@acme.com";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "password123";

async function signIn(page: Page, path = "/login") {
  await page.goto(path);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
}

for (const next of ["//example.com/phishing", "/\\example.com/phishing"]) {
  test(`sign in does not redirect to another site: ${next}`, async ({
    page,
  }) => {
    await signIn(page, `/login?next=${encodeURIComponent(next)}`);

    await expect(page).toHaveURL(/^http:\/\/localhost:\d+\/dashboard$/);
  });
}

test("sign in returns to the requested page", async ({ page }) => {
  await signIn(page, "/login?next=%2Fcustomers%3Fpage%3D1");

  await expect(page).toHaveURL(/\/customers\?page=1$/);
});

test("a revoked session returns to the sign in page", async ({ page }) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.route("**/customers?*", (route) =>
    route.fulfill({
      status: 401,
      headers: { "access-control-allow-origin": "*" },
      json: { statusCode: 401, message: "Unauthorized" },
    }),
  );
  await page.getByRole("link", { name: "Customers" }).click();

  await expect(page).toHaveURL(/\/login\?next=%2Fcustomers$/);
  expect(
    await page.evaluate(() =>
      window.localStorage.getItem("admin-dashboard.access-token"),
    ),
  ).toBeNull();
});
