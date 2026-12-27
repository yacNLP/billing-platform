/** The message sent by the API, or the fallback when there is none to show. */
export function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error !== "object" || error === null) {
    return fallback;
  }

  if (
    "data" in error &&
    typeof error.data === "object" &&
    error.data !== null &&
    "message" in error.data
  ) {
    const { message } = error.data;

    // One message for each invalid field.
    if (Array.isArray(message) && message.length > 0) {
      return message.join(". ");
    }

    if (typeof message === "string") {
      return message;
    }
  }

  if ("error" in error && typeof error.error === "string") {
    return error.error;
  }

  return fallback;
}

/** True when what was confirmed changed in the meantime, or is not possible. */
export function isConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    error.status === 409
  );
}
