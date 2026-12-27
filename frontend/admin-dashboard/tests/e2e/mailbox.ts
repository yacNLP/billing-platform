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
        return JSON.parse(await readFile(join(directory, file), "utf8")) as Email;
      } catch {
        return null;
      }
    }),
  );

  return emails.filter((email): email is Email => email?.to === to);
}

/**
 * The path of the last link to a page received at an address. The API must run
 * with EMAIL_MODE=file.
 */
export async function receivedLink(to: string, page: string): Promise<string> {
  let link = "";
  await expect(async () => {
    const links = (await readEmails(to)).flatMap(
      ({ text }) => text.match(new RegExp(`/${page}\\?token=\\w+`)) ?? [],
    );
    link = links.at(-1) ?? "";
    expect(link).not.toBe("");
  }).toPass({ timeout: 10_000 });

  return link;
}
