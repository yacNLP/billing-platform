import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { expect } from "@playwright/test";

const directory =
  process.env.EMAIL_FILE_DIRECTORY ??
  join(__dirname, "../../../../backend/billing-service/tmp/emails");

type Email = { to: string; subject: string; text: string };

async function readEmails(to: string): Promise<Email[]> {
  const files = await readdir(directory).catch(() => []);
  // Another test can be writing one.
  const emails = await Promise.all(
    files.sort().map(async (file) => {
      try {
        return JSON.parse(
          await readFile(join(directory, file), "utf8"),
        ) as Email;
      } catch {
        return null;
      }
    }),
  );

  return emails.filter((email): email is Email => email?.to === to);
}

/** The last text that looks like this among the emails of an address. */
async function received(to: string, pattern: RegExp): Promise<string> {
  let text = "";
  await expect(async () => {
    const found = (await readEmails(to)).flatMap(
      (email) => email.text.match(pattern) ?? [],
    );
    text = found.at(-1) ?? "";
    expect(text).not.toBe("");
  }).toPass({ timeout: 10_000 });

  return text;
}

/**
 * The path of the last link to a page received at an address. The API must run
 * with EMAIL_MODE=file.
 */
export function receivedLink(to: string, page: string): Promise<string> {
  return received(to, new RegExp(`/${page}\\?token=\\w+`));
}

/** The same, for a customer and the portal of a company. */
export function receivedPortalLink(to: string): Promise<string> {
  return received(to, /\/portal\/[\w-]+#\w+/);
}
