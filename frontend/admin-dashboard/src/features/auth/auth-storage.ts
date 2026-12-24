const AUTH_TOKEN_STORAGE_KEY = "admin-dashboard.access-token";

const isBrowser = () => typeof window !== "undefined";

export function getStoredAccessToken(): string | null {
  if (!isBrowser()) {
    return null;
  }

  return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
}

export function persistAccessToken(token: string): void {
  if (!isBrowser()) {
    return;
  }

  window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
}

/**
 * Removes the token of an ended session. The storage is shared by all tabs, so
 * a newer token, stored by another tab, is kept.
 */
export function forgetAccessToken(token: string): void {
  if (getStoredAccessToken() === token) {
    clearStoredAccessToken();
  }
}

export function clearStoredAccessToken(): void {
  if (!isBrowser()) {
    return;
  }

  window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
}
