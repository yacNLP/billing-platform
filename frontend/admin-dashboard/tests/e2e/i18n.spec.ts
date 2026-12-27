import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { findApiTranslation } from "../../src/i18n/api-messages";
import { createWorkspace, daysAgo, signIn } from "./workspace";

const apiSources = join(__dirname, "../../../../backend/billing-service/src");

/** For the administrator of the server, or that no user can cause. */
const neverShown = [
  /configured|EMAIL_|BILLING_JOBS_CRON|TRUST_PROXY_HOPS|JWT_SECRET/,
  /^(Actor user|Tenant|Session) not resolved$/,
  /^Invalid (session|token payload)$/,
  /^Origin not allowed$/,
  /^failureReason must|^paidAt must|cannot be changed$|does not match customerId$/,
];

test.describe("in French", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the dashboard is in French, then in the language of the account", async ({
    page,
    request,
  }) => {
    const { email, subscribe } = await createWorkspace(request, "fr");
    await subscribe(daysAgo(40));
    const html = page.locator("html");

    await page.goto("/login");
    await expect(html).toHaveAttribute("lang", "fr");
    await expect(
      page.getByRole("button", { name: "Se connecter" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "English" }).click();
    await expect(html).toHaveAttribute("lang", "en");

    // The account is in French, whatever this browser used before.
    await signIn(page, email, "/invoices");
    await expect(html).toHaveAttribute("lang", "fr");
    await expect(
      page.getByRole("heading", { level: 1, name: "Factures" }),
    ).toBeVisible();
    await expect(page.getByText("10,00 €").first()).toBeVisible();

    await page.goto("/account");
    await page.getByRole("button", { name: "Modifier" }).first().click();
    await page.getByLabel("Nom").fill("Camille Petit");
    await page.getByLabel("Langue de l'interface").selectOption("en");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(html).toHaveAttribute("lang", "en");
    await page.goto("/invoices");
    await expect(
      page.getByRole("heading", { level: 1, name: "Invoices" }),
    ).toBeVisible();
    await expect(page.getByText("10.00 EUR").first()).toBeVisible();
  });
});

test("every message of the API has a French translation", async () => {
  const files = (await readdir(apiSources, { recursive: true })).filter(
    (file) => file.endsWith(".ts") && !file.endsWith(".spec.ts"),
  );
  const missing: string[] = [];

  for (const file of files) {
    const source = await readFile(join(apiSources, file), "utf8");
    const thrown =
      /(?:\w+Exception|CsvError)\(\s*(?:'((?:[^'\\]|\\.)*)'|`([^`]*)`|"([^"]*)")/g;

    for (const [, single, template, double] of source.matchAll(thrown)) {
      const message = (single ?? template ?? double)
        // An id, or a date: a number stands for both.
        .replace(/\$\{[^}]*toISOString\(\)\}/g, "2026-01-01T00:00:00.000Z")
        .replace(/\$\{[^}]*\}/g, "1")
        .replace(/\\'/g, "'");

      if (
        !neverShown.some((pattern) => pattern.test(message)) &&
        findApiTranslation(message) === undefined
      ) {
        missing.push(`${file}: ${message}`);
      }
    }
  }

  expect(missing).toEqual([]);
});
