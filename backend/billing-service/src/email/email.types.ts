export type EmailAttachment = {
  content: Buffer | string;
  contentType: string;
  filename: string;
};

export type EmailProvider = 'noop' | 'file' | 'resend';

export type SendEmailInput = {
  attachments?: EmailAttachment[];
  html?: string;
  /** The provider sends only once the emails with the same key. */
  idempotencyKey?: string;
  replyTo?: string;
  subject: string;
  text?: string;
  to: string;
};

export type SendEmailResult = {
  messageId: string | null;
  provider: EmailProvider;
  sent: boolean;
};
