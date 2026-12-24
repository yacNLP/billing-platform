export const DEFAULT_REDIRECT_PATH = "/dashboard";

/**
 * Returns the page to open after sign in. The value comes from the URL, so only
 * paths of this application are accepted.
 */
export function getSafeRedirectPath(nextPath: unknown): string {
  if (typeof nextPath !== "string" || !nextPath.startsWith("/")) {
    return DEFAULT_REDIRECT_PATH;
  }

  const origin = "http://app.invalid";

  try {
    const url = new URL(nextPath, origin);
    const path = `${url.pathname}${url.search}${url.hash}`;

    // Browsers read a path that starts with "//" as another host. Checked on
    // the result, because "/\host" and "/.//host" are normalized to it.
    return url.origin === origin && !path.startsWith("//")
      ? path
      : DEFAULT_REDIRECT_PATH;
  } catch {
    return DEFAULT_REDIRECT_PATH;
  }
}
