import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

import { type APIRequestContext, expect, type Page } from "@playwright/test";

import {
  totpCode,
  totpStep,
} from "../../../../backend/billing-service/src/auth/totp";
import { receivedLink } from "./mailbox";

import { TERMS_VERSION } from "../../src/features/legal/documents";

const apiUrl = process.env.E2E_API_URL ?? "http://localhost:3000";
const password = "password123";
const DAY_MS = 24 * 60 * 60 * 1000;

/** What an invoice must say about the company, which does not bill the VAT. */
export const sellerDetails = {
  addressLine1: "5 rue des Essais",
  postalCode: "75011",
  city: "Paris",
  country: "FR",
  siren: "303265045",
  legalForm: "EI",
  vatRegime: "EXEMPT",
  defaultCurrency: "EUR",
  paymentTerms: 30,
};
/** What an invoice must say about a customer. */
export const customerAddress = {
  addressLine1: "8 rue du Client",
  postalCode: "33000",
  city: "Bordeaux",
  country: "FR",
};

export const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

/** A brand new tenant, so that tests do not depend on shared data. */
export async function createWorkspace(
  request: APIRequestContext,
  locale: "en" | "fr" = "en",
  companyName = "Suspension workspace",
  /** False for a company, and its customer, that cannot be billed yet. */
  isComplete = true,
) {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const email = `suspension_${suffix}@example.com`;
  const signup = await request.post(`${apiUrl}/auth/signup`, {
    data: {
      companyName,
      email,
      locale,
      password,
      acceptedTerms: TERMS_VERSION,
    },
  });
  const { accessToken } = await signup.json();
  const headers = { authorization: `Bearer ${accessToken}` };

  async function create(path: string, data: object) {
    const response = await request.post(`${apiUrl}${path}`, { data, headers });
    expect(response.status(), await response.text()).toBe(201);
    return response.json();
  }

  async function get(path: string) {
    const response = await request.get(`${apiUrl}${path}`, { headers });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  }

  async function patch(path: string, data: object = {}) {
    const response = await request.patch(`${apiUrl}${path}`, { data, headers });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  }

  async function put(path: string, data: object) {
    const response = await request.put(`${apiUrl}${path}`, { data, headers });
    expect(response.status(), await response.text()).toBe(200);
  }

  async function post<T>(path: string, data: object): Promise<T> {
    const response = await request.post(`${apiUrl}${path}`, { data, headers });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json() as Promise<T>;
  }

  /** As after a click on the link of the email. */
  async function verifyEmail() {
    const link = await receivedLink(email, "verify-email");
    await post("/auth/verify-email", { token: link.split("token=")[1] });
  }

  /** Gives the recovery codes: each one signs in once, without waiting. */
  async function turnOnTwoFactor(): Promise<string[]> {
    const { secret } = await post<{ secret: string }>(
      "/account/two-factor/setup",
      { currentPassword: password },
    );
    const { recoveryCodes } = await post<{ recoveryCodes: string[] }>(
      "/account/two-factor/confirm",
      { code: phoneCode(secret) },
    );

    return recoveryCodes;
  }

  if (isComplete) {
    await put("/tenant-settings", {
      ...sellerDetails,
      companyName,
      billingEmail: email,
    });
  }

  const product = await create("/products", { name: "Product" });
  const plan = await create("/plans", {
    code: `PLAN_${suffix}`,
    name: "Ten days",
    productId: product.id,
    amount: 1000,
    currency: "EUR",
    interval: "DAY",
    intervalCount: 10,
    trialDays: 0,
  });
  const customer = await create("/customers", {
    name: "Customer",
    email: `customer_${suffix}@example.com`,
    ...(isComplete ? customerAddress : {}),
  });
  const subscribe = (startDate: Date) =>
    create("/subscriptions", {
      customerId: customer.id,
      planId: plan.id,
      startDate: startDate.toISOString(),
    });

  return {
    create,
    customer,
    email,
    get,
    patch,
    plan,
    product,
    put,
    subscribe,
    turnOnTwoFactor,
    verifyEmail,
  };
}

/** What the authentication app shows, now or some periods of 30 s later. */
export const phoneCode = (secret: string, offset = 0) =>
  totpCode(secret, totpStep() + offset);

/**
 * Works at RevenueOps: only a script on the server gives this right. Gives the
 * recovery codes, as the internal administration asks for a second factor.
 */
export async function makeStaff({
  email,
  turnOnTwoFactor,
  verifyEmail,
}: Awaited<ReturnType<typeof createWorkspace>>): Promise<string[]> {
  await verifyEmail();
  const recoveryCodes = await turnOnTwoFactor();
  await promisify(execFile)("npm", ["run", "db:set-staff"], {
    cwd: join(__dirname, "../../../../backend/billing-service"),
    env: { ...process.env, STAFF_EMAIL: email },
  });

  return recoveryCodes;
}

/** The accounts of the development data are in French. */
export async function chooseEnglish(
  request: APIRequestContext,
  credentials: { email: string; password: string },
) {
  const login = await request.post(`${apiUrl}/auth/login`, {
    data: credentials,
  });
  const { accessToken } = await login.json();
  const response = await request.patch(`${apiUrl}/account`, {
    data: { locale: "en" },
    headers: { authorization: `Bearer ${accessToken}` },
  });
  expect(response.status(), await response.text()).toBe(200);
}

/** Searches in a field that looks the records up on the server, and picks one. */
export async function pick(page: Page, label: string, text: string) {
  const field = page.getByRole("combobox", { name: label });
  await field.fill(text);
  await page.getByRole("listbox").getByRole("option", { name: text }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  expect(await field.inputValue()).toContain(text);
}

export async function signIn(
  page: Page,
  email: string,
  next: string,
  recoveryCode?: string,
) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();

  if (recoveryCode) {
    await page.getByRole("button", { name: /use a recovery code/ }).click();
    await page.getByLabel("Recovery code").fill(recoveryCode);
    await page.getByRole("button", { name: "Sign in" }).click();
  }

  await page.waitForURL(`**${next}`);
}
