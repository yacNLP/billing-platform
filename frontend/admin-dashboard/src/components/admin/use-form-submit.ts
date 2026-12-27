import { useState, type FormEvent } from "react";

import { getErrorMessage } from "@/lib/api-error";

/** Sends the form, and shows why the API refused it. */
export function useFormSubmit(
  save: () => Promise<string>,
  onSaved: (message: string) => void,
) {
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
          : getErrorMessage(error, "Unable to save. Try again."),
      );
    }
  }

  return { errorMessage, handleSubmit };
}
