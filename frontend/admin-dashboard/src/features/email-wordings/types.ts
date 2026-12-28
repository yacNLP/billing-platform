export type WordingKind =
  "invoice" | "reminder_before_due" | "reminder_after_due" | "signature";
export type WordingLocale = "fr" | "en";

export type WordingText = {
  /** Null for the signature. */
  subject: string | null;
  text: string;
};

export type EmailWording = WordingText & {
  kind: WordingKind;
  locale: WordingLocale;
  isCustom: boolean;
  updatedAt: string | null;
  default: WordingText;
};

export type EmailWordings = { variables: string[]; wordings: EmailWording[] };

export type WordingKey = Pick<EmailWording, "kind" | "locale">;

export type EmailPreview = { subject: string; text: string; html: string };
