/** The lists filter on one value, or on several separated by commas. */
export type OneOrTwo<T extends string> = T | `${T},${T}`;

export function parsePositiveInteger(value: string | null): number | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    return undefined;
  }

  return parsed;
}

/** The filters of a submitted form in the URL, back on the first page. */
export function withFilters(
  searchParams: URLSearchParams,
  form: HTMLFormElement,
  names: string[],
): URLSearchParams {
  const nextParams = new URLSearchParams(searchParams.toString());
  const formData = new FormData(form);

  for (const name of names) {
    const value = String(formData.get(name) ?? "").trim();

    if (value) {
      nextParams.set(name, value);
    } else {
      nextParams.delete(name);
    }
  }

  nextParams.set("page", "1");

  return nextParams;
}
