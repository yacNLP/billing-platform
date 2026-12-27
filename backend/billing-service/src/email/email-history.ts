import { Prisma } from '@prisma/client';

/** What the history shows of an email: never its content, which is erased. */
export const EMAIL_SUMMARY = {
  id: true,
  kind: true,
  recipient: true,
  subject: true,
  reminderDay: true,
  status: true,
  attempts: true,
  lastError: true,
  createdAt: true,
  sentAt: true,
} satisfies Prisma.EmailMessageSelect;
