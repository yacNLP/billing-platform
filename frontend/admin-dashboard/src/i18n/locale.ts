export type Locale = "fr" | "en";

export const LOCALE_COOKIE = "locale";

/** French, unless the user chose English. */
export function toLocale(value: string | undefined): Locale {
  return value === "en" ? "en" : "fr";
}
