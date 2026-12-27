"use client";

import { useI18n } from "@/i18n/i18n";
import { countryCodes } from "@/lib/countries";

type CountrySelectProps = {
  className: string;
  disabled?: boolean;
  id?: string;
  onChange: (code: string) => void;
  /** A code. Anything else shows as nothing chosen. */
  value: string;
};

/** The countries by their name: nobody has to know their codes. */
export function CountrySelect({ onChange, ...select }: CountrySelectProps) {
  const { countryName, locale, t } = useI18n();
  const countries = countryCodes
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  // Named here: a label around it would also read every country.
  return (
    <select
      aria-label={t("Country")}
      {...select}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{t("Choose a country")}</option>
      {countries.map(({ code, name }) => (
        <option key={code} value={code}>
          {name}
        </option>
      ))}
    </select>
  );
}
