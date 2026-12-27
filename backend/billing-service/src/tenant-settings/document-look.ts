import type { TenantSettings } from '@prisma/client';

/** How the company dresses its documents. Frozen with each issued one. */
export type DocumentLook = {
  /** Of a picture that never changes. */
  logoId: number | null;
  accentColor: string | null;
  paymentTerms: string | null;
  note: string | null;
};

export function documentLookOf(
  settings: Pick<
    TenantSettings,
    'logoId' | 'accentColor' | 'paymentTermsText' | 'documentNote'
  > | null,
): DocumentLook {
  return {
    logoId: settings?.logoId ?? null,
    accentColor: settings?.accentColor ?? null,
    paymentTerms: settings?.paymentTermsText || null,
    note: settings?.documentNote || null,
  };
}

// What the WCAG asks for a text of a normal size.
const MIN_CONTRAST = 4.5;

/** Whether a text of this color, like #1d4ed8, can be read on white paper. */
export function isReadableOnWhite(color: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255;

    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;

  return 1.05 / (luminance + 0.05) >= MIN_CONTRAST;
}
