"use client";

import { useState, type FormEvent } from "react";

import { useI18n } from "@/i18n/i18n";

/** Sends the form, and shows why the API refused it. */
export function useFormSubmit(
  save: () => Promise<string>,
  onSaved: (message: string) => void,
) {
  const { getErrorMessage, t } = useI18n();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    try {
      onSaved(await save());
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : getErrorMessage(error, t("Unable to save. Try again.")),
      );
    }
  }

  return { errorMessage, handleSubmit };
}
