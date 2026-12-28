import Link from "next/link";

import { useI18n } from "@/i18n/i18n";

/** To check before a company uses RevenueOps. */
export function AcceptTermsField({
  isAccepted,
  onChange,
}: {
  isAccepted: boolean;
  onChange: (isAccepted: boolean) => void;
}) {
  const { t } = useI18n();

  return (
    <div className="flex items-start gap-3 text-sm leading-6 text-slate-700">
      <input
        checked={isAccepted}
        className="mt-1 size-4 shrink-0 accent-[var(--color-accent)]"
        id="accept-terms"
        onChange={({ target }) => onChange(target.checked)}
        required
        type="checkbox"
      />
      <p>
        <label htmlFor="accept-terms">
          {t("I accept the terms of service for my company.")}
        </label>{" "}
        <Link
          className="font-medium text-[var(--color-accent)] underline underline-offset-4"
          href="/legal/terms"
          target="_blank"
        >
          {t("Read the terms")}
        </Link>
      </p>
    </div>
  );
}
