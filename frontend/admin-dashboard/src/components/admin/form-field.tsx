"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";

import { useI18n } from "@/i18n/i18n";

type FormFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "className" | "id" | "onChange" | "value"
> & {
  hint?: ReactNode;
  label: string;
  onChange: (value: string) => void;
  value: string;
};

export function FormField({ hint, label, onChange, ...input }: FormFieldProps) {
  const id = useId();

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <input
        {...input}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
        id={id}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? (
        <p className="text-xs leading-5 text-slate-600" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Announced by screen readers as soon as it appears. */
export function FormError({ message }: { message: string | null }) {
  return message ? (
    <p
      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
      role="alert"
    >
      {message}
    </p>
  ) : null;
}

export function SubmitButton({
  children,
  isLoading,
  loadingLabel,
}: {
  children: string;
  isLoading: boolean;
  loadingLabel?: string;
}) {
  const { t } = useI18n();
  return (
    <button
      className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
      disabled={isLoading}
      type="submit"
    >
      {isLoading ? (loadingLabel ?? t("Saving...")) : children}
    </button>
  );
}

type SelectFieldProps<T extends string> = {
  disabled?: boolean;
  hint?: ReactNode;
  label: string;
  onChange: (value: T) => void;
  options: { label: string; value: T }[];
  value: T;
};

export function SelectField<T extends string>({
  hint,
  label,
  onChange,
  options,
  ...select
}: SelectFieldProps<T>) {
  const id = useId();

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <select
        {...select}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
        id={id}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint ? (
        <p className="text-xs leading-5 text-slate-600" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type CheckboxFieldProps = {
  checked: boolean;
  disabled?: boolean;
  hint?: ReactNode;
  label: string;
  onChange: (value: boolean) => void;
};

export function CheckboxField({
  hint,
  label,
  onChange,
  ...input
}: CheckboxFieldProps) {
  const id = useId();

  return (
    <div className="flex items-start gap-3">
      <input
        {...input}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="mt-1 size-4 shrink-0 accent-[var(--color-accent)]"
        id={id}
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <div>
        <label className="text-sm font-medium text-slate-700" htmlFor={id}>
          {label}
        </label>
        {hint ? (
          <p className="text-xs leading-5 text-slate-600" id={`${id}-hint`}>
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}
