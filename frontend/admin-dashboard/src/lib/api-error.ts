/** The messages sent by the API, or none when there is nothing to show. */
export function getApiMessages(error: unknown): string[] {
  if (typeof error !== "object" || error === null) {
    return [];
  }

  if (
    "data" in error &&
    typeof error.data === "object" &&
    error.data !== null &&
    "message" in error.data
  ) {
    const { message } = error.data;

    // One message for each invalid field.
    if (Array.isArray(message)) {
      return message.map(String);
    }

    if (typeof message === "string") {
      return [message];
    }
  }

  return [];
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
