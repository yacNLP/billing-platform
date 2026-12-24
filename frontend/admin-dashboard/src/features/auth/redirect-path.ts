export const DEFAULT_REDIRECT_PATH = "/dashboard";

/**
 * Returns the page to open after sign in. The value comes from the URL, so only
 * paths of this application are accepted ("//host" and "/\host" are not).
 */
export function getSafeRedirectPath(nextPath: unknown): string {
  if (typeof nextPath !== "string" || !nextPath.startsWith("/")) {
    return DEFAULT_REDIRECT_PATH;
  }

  const origin = "http://app.invalid";

  try {
    const url = new URL(nextPath, origin);

    return url.origin === origin
      ? `${url.pathname}${url.search}${url.hash}`
      : DEFAULT_REDIRECT_PATH;
  } catch {
    return DEFAULT_REDIRECT_PATH;
  }
}
