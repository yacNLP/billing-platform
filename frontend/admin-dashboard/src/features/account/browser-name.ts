import type { I18n } from "@/i18n/create-i18n";

// Edge and Opera also contain "Chrome", which also contains "Safari".
const BROWSERS = [
  ["Edg/", "Edge"],
  ["OPR/", "Opera"],
  ["Firefox/", "Firefox"],
  ["Chrome/", "Chrome"],
  ["Safari/", "Safari"],
] as const;

// Android also contains "Linux", and iPhone "Mac OS X".
const SYSTEMS = [
  ["iPhone", "iPhone"],
  ["iPad", "iPad"],
  ["Android", "Android"],
  ["Windows", "Windows"],
  ["Mac OS X", "macOS"],
  ["Linux", "Linux"],
] as const;

/** "Firefox on Windows", enough for users to recognize their devices. */
export function describeBrowser(userAgent: string | null, { t }: I18n): string {
  const find = (names: readonly (readonly [string, string])[]) =>
    names.find(([mark]) => userAgent?.includes(mark))?.[1];
  const browser = find(BROWSERS) ?? t("Unknown browser");
  const system = find(SYSTEMS);

  return system ? t("{browser} on {system}", { browser, system }) : browser;
}
