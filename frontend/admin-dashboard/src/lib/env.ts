export const env = {
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3000",
  /** Shown on the public pages. Empty: no contact link. */
  contactEmail: process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "",
};
