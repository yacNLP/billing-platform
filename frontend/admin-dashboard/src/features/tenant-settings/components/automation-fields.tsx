"use client";

import type { I18n } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";

const DAY_CHOICES = [-7, -3, 0, 3, 7, 15, 30, 45, 60];
/** The API accepts no more. */
const MAX_REMINDERS = 6;

export function AutomationWarning({
  areEmailsEnabled,
  areJobsScheduled,
}: {
  areEmailsEnabled: boolean;
  areJobsScheduled: boolean;
}) {
  const { t } = useI18n();
  if (areEmailsEnabled && areJobsScheduled) {
    return null;
  }

  return (
    <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900 md:col-span-2">
      {areEmailsEnabled
        ? t(
            "The schedule is off on this server: run the two sending jobs in Automatic tasks.",
          )
        : t("The emails are off on this server: nothing is sent for now.")}
    </p>
  );
}

type ReminderDaysProps = {
  days: number[];
  isDisabled: boolean;
  onChange: (days: number[]) => void;
};

export function ReminderDays({
  days,
  isDisabled,
  onChange,
}: ReminderDaysProps) {
  const i18n = useI18n();
  const { t } = i18n;
  // A day set through the API stays visible.
  const choices = [...new Set([...DAY_CHOICES, ...days])].sort((a, b) => a - b);

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-slate-700">
        {t("Payment reminders, {max} at most", { max: MAX_REMINDERS })}
      </legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((day) => {
          const isChecked = days.includes(day);

          return (
            <label
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
                isChecked
                  ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-slate-950"
                  : "border-[var(--color-border)] bg-white text-slate-700"
              }`}
              key={day}
            >
              <input
                checked={isChecked}
                className="accent-[var(--color-accent)]"
                disabled={
                  isDisabled || (!isChecked && days.length >= MAX_REMINDERS)
                }
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...days, day].sort((a, b) => a - b)
                      : days.filter((each) => each !== day),
                  )
                }
                type="checkbox"
              />
              {dayLabel(day, i18n)}
            </label>
          );
        })}
      </div>
      <p className="text-xs leading-5 text-slate-600">
        {t(
          "A reminder says what remains to pay, with the invoice attached. Each one is sent once.",
        )}
      </p>
    </fieldset>
  );
}

function dayLabel(day: number, { t }: I18n): string {
  if (day === 0) {
    return t("On the due date");
  }

  return day < 0
    ? t("{count} day before|{count} days before", { count: -day })
    : t("{count} day after|{count} days after", { count: day });
}
