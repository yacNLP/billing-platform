import { cookies } from "next/headers";

import { createI18n } from "@/i18n/create-i18n";
import { LOCALE_COOKIE, toLocale } from "@/i18n/locale";

/** For the titles of the public pages, which the server writes. */
export async function getServerI18n() {
  return createI18n(toLocale((await cookies()).get(LOCALE_COOKIE)?.value));
}
