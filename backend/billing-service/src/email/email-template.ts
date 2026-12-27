import type { SendEmailInput } from './email.types';

export const LOCALES = ['fr', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export function toLocale(value: string): Locale {
  return value === 'en' ? 'en' : 'fr';
}

type EmailTemplate = {
  locale: Locale;
  /** Shown at the top: the company that writes, or RevenueOps. */
  sender: string;
  title: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  /** What the company ends its emails with, under the button. */
  signature?: string;
  /** Small print, under the button. */
  note?: string;
};

const LINK_HINT: Record<Locale, string> = {
  fr: 'Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :',
  en: 'If the button does not work, copy this link into your browser:',
};

const TEXT_COLOR = '#0f172a';
const MUTED_COLOR = '#475569';

/**
 * One layout for every email. Tables and inline styles only: mail clients
 * ignore the rest. The values are escaped here, the callers pass plain text.
 */
export function renderEmail(
  template: EmailTemplate,
): Required<Pick<SendEmailInput, 'text' | 'html'>> {
  const { locale, sender, title, paragraphs, action, signature, note } =
    template;
  const text = [
    title,
    ...paragraphs,
    ...(action ? [`${action.label} : ${action.url}`] : []),
    ...(signature ? [signature] : []),
    ...(note ? [note] : []),
    sender,
  ].join('\n\n');
  const button = action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:${TEXT_COLOR};color:#ffffff;text-decoration:none;font-weight:600">${escapeHtml(action.label)}</a></p>
<p style="margin:0 0 16px;font-size:13px;line-height:20px;color:${MUTED_COLOR}">${LINK_HINT[locale]}<br><a href="${escapeHtml(action.url)}" style="color:${MUTED_COLOR};word-break:break-all">${escapeHtml(action.url)}</a></p>`
    : '';
  const html = `<!doctype html>
<html lang="${locale}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:${TEXT_COLOR}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px"><tr><td style="padding:32px">
<p style="margin:0 0 16px;font-size:14px;font-weight:600;color:${MUTED_COLOR}">${escapeHtml(sender)}</p>
<h1 style="margin:0 0 16px;font-size:22px;line-height:30px">${escapeHtml(title)}</h1>
${paragraphs.map(toHtml).join('\n')}
${button}
${signature ? toHtml(signature) : ''}
${note ? `<p style="margin:0;font-size:13px;line-height:20px;color:${MUTED_COLOR}">${escapeHtml(note)}</p>` : ''}
</td></tr></table>
</td></tr></table>
</body>
</html>`;

  return { text, html };
}

function toHtml(paragraph: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;line-height:24px">${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
