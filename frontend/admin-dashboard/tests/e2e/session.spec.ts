import { expect, test, type Page } from "@playwright/test";

import {
  chooseEnglish,
  createWorkspace,
  signIn as signInAs,
} from "./workspace";

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "admin@acme.com";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "password123";

test.beforeAll(({ request }) =>
  chooseEnglish(request, { email: adminEmail, password: adminPassword }),
);

async function signIn(page: Page, path = "/login") {
  await page.goto(path);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
}

const externalPaths = [
  "//example.com/phishing",
  "/\\example.com/phishing",
  "/.//example.com/phishing",
  "/customers/..//example.com/phishing",
];

for (const next of externalPaths) {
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

/** Only the API: Next also loads its page from /customers, with _rsc. */
const isCustomersRequest = ({ pathname, searchParams }: URL) =>
  pathname.endsWith("/customers") && searchParams.has("pageSize");

const refuseCustomers = (page: Page) =>
  page.route(isCustomersRequest, (route) =>
    route.fulfill({
      status: 401,
      headers: {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
      },
      json: { statusCode: 401, message: "Unauthorized" },
    }),
  );

test("a revoked session returns to the sign in page", async ({ page }) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/dashboard$/);

  await refuseCustomers(page);
  await page.getByRole("link", { name: "Customers" }).click();

  await expect(page).toHaveURL(/\/login\?next=%2Fcustomers$/);
});

test("a reload keeps the session, which scripts cannot read", async ({
  page,
}) => {
  await signIn(page, "/login?next=%2Fproducts");
  await expect(page).toHaveURL(/\/products$/);

  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Products", level: 1 }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => [
      document.cookie,
      window.localStorage.length,
      window.sessionStorage.length,
    ]),
  ).toEqual(["locale=en", 0, 0]);
});

test("an expired access token is renewed without the user noticing", async ({
  page,
}) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("link", { name: "My account" })).toBeVisible();

  // The next requests are refused once, as with a token of 16 minutes ago.
  let refused = 0;
  let refreshes = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/auth/refresh")) {
      refreshes += 1;
    }
  });
  await page.route(/\/(customers|products)\?/, async (route) => {
    const headers = { ...route.request().headers() };

    if (refreshes === 0 && route.request().method() === "GET") {
      refused += 1;
      headers.authorization = "Bearer expired";
    }
    await route.continue({ headers });
  });
  await page.getByRole("link", { name: "Customers" }).click();

  await expect(
    page.getByRole("heading", { name: "Customers", level: 1 }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/customers$/);
  await expect.poll(() => refreshes).toBe(1);
  expect(refused).toBeGreaterThan(0);
  await expect(
    page.getByRole("link", { name: "Details" }).first(),
  ).toBeVisible();
});

test("signing out closes the session of every tab", async ({ page }) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  const otherTab = await page.context().newPage();
  await otherTab.goto("/products");
  await expect(
    otherTab.getByRole("heading", { name: "Products", level: 1 }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/);

  await otherTab.getByRole("link", { name: "Customers" }).click();
  await expect(otherTab).toHaveURL(/\/login\?next=%2Fcustomers$/);
});

test("a tab never goes on in the workspace of another user", async ({
  page,
  request,
}) => {
  const first = await createWorkspace(request);
  const second = await createWorkspace(request);
  await signInAs(page, first.email, "/products");

  // The same browser signs in as somebody else in another tab.
  const otherTab = await page.context().newPage();
  await otherTab.goto("/products");
  await otherTab.getByRole("button", { name: "Logout" }).click();
  await expect(otherTab).toHaveURL(/\/login/);
  await signInAs(otherTab, second.email, "/products");

  await page.getByRole("link", { name: "Customers" }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Fcustomers$/);

  // That does not end the newer session.
  await otherTab.reload();
  await expect(
    otherTab.getByRole("heading", { name: "Products", level: 1 }),
  ).toBeVisible();
});
