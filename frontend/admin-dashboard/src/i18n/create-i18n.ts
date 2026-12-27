import { translateApiMessage } from "@/i18n/api-messages";
import { fr } from "@/i18n/fr";
import type { Locale } from "@/i18n/locale";
import { getApiMessages } from "@/lib/api-error";
import { minorUnitDigits, toAmountInput } from "@/lib/money";

/** The English text itself. A key without its translation does not compile. */
export type MessageKey = keyof typeof fr;
export type MessageParams = Record<string, string | number>;

const INTL_LOCALES: Record<Locale, string> = { fr: "fr-FR", en: "en-US" };

export type I18n = ReturnType<typeof createI18n>;

export function createI18n(locale: Locale) {
  const intlLocale = INTL_LOCALES[locale];
  const plurals = new Intl.PluralRules(intlLocale);
  // The days of the documents and of the periods, the same as in the PDF.
  const dates = new Intl.DateTimeFormat(intlLocale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const dateTimes = new Intl.DateTimeFormat(intlLocale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const months = new Intl.DateTimeFormat(intlLocale, {
    year: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const compactNumbers = new Intl.NumberFormat(intlLocale, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const regions = new Intl.DisplayNames(intlLocale, { type: "region" });

  /**
   * Replaces {name} by its parameter. A text with a plural has two forms, "1
   * item|{count} items", chosen from its parameter `count`.
   */
  function t(key: MessageKey, params?: MessageParams): string {
    const text: string = locale === "fr" ? fr[key] : key;

    if (!params) {
      return text;
    }

    const [singular, plural = singular] = text.split("|");
    const form =
      plurals.select(Number(params.count ?? 1)) === "one" ? singular : plural;

    return form.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
  }

  /** The API writes in English. */
  function tApi(message: string): string {
    return locale === "fr" ? translateApiMessage(message) : message;
  }

  return {
    locale,
    t,
    tApi,
    countryName: (code: string) => regions.of(code) ?? code,
    formatDate: (value: string | Date) => dates.format(new Date(value)),
    /** The first and the last day of a period, which ends where the next starts. */
    formatPeriod(start: string | Date, end: string | Date): string {
      const lastDay = new Date(end);
      lastDay.setUTCHours(0, 0, 0, 0);
      lastDay.setTime(
        Math.max(lastDay.getTime() - 1, new Date(start).getTime()),
      );

      return [new Date(start), lastDay]
        .map((day) => dates.format(day))
        .join(" → ");
    },
    formatDateTime: (value: string | Date) => dateTimes.format(new Date(value)),
    /** From a month such as "2027-01". */
    formatMonth: (month: string) => months.format(new Date(`${month}-01`)),
    /** Without the currency, for the axis of a chart. */
    formatCompactMoney: (minorUnits: number, currency: string) =>
      compactNumbers.format(minorUnits / 10 ** minorUnitDigits(currency)),
    formatMoney(minorUnits: number, currency: string): string {
      const amount = toAmountInput(minorUnits, currency);

      if (locale === "en") {
        return `${amount} ${currency}`;
      }

      return new Intl.NumberFormat(intlLocale, {
        style: "currency",
        currency,
        minimumFractionDigits: minorUnitDigits(currency),
        maximumFractionDigits: minorUnitDigits(currency),
      }).format(Number(amount));
    },
    formatNumber: (value: number) => value.toLocaleString(intlLocale),
    formatPercent: (value: number) =>
      (value / 100).toLocaleString(intlLocale, {
        style: "percent",
        maximumFractionDigits: 2,
      }),
    /** What the API answered, or the fallback when it said nothing. */
    getErrorMessage: (error: unknown, fallback: string) =>
      getApiMessages(error).map(tApi).join(". ") || fallback,
  };
}
