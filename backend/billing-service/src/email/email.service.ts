import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import { CreateEmailOptions, Resend } from 'resend';
import { getEmailFileDirectory, getEmailMode } from '../config/env';
import {
  EmailAttachment,
  SendEmailInput,
  SendEmailResult,
} from './email.types';

/** The provider refuses this email: another attempt would fail the same way. */
export class EmailRejectedError extends InternalServerErrorException {}

const REJECTED_STATUSES = [400, 413, 422];

/** Hands an email to the provider. Everything else goes through the outbox. */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const emailMode = getEmailMode();

    if (emailMode === 'noop') {
      this.logger.log(
        `noop email attachments=${input.attachments?.length ?? 0}`,
      );

      return {
        messageId: null,
        provider: 'noop',
        sent: true,
      };
    }

    if (emailMode === 'file') {
      return await this.writeToFile(input);
    }

    return await this.sendWithResend(input);
  }

  /** A local mailbox, to follow the links of the emails without a provider. */
  private async writeToFile(input: SendEmailInput): Promise<SendEmailResult> {
    const directory = getEmailFileDirectory();
    const messageId = `${Date.now()}-${randomUUID()}`;
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, `${messageId}.json`),
      JSON.stringify({
        ...input,
        attachments: input.attachments?.map(({ filename }) => filename) ?? [],
      }),
    );

    return { messageId, provider: 'file', sent: true };
  }

  private async sendWithResend(
    input: SendEmailInput,
  ): Promise<SendEmailResult> {
    const resendApiKey = process.env.RESEND_API_KEY?.trim();

    if (!resendApiKey) {
      throw new InternalServerErrorException(
        'RESEND_API_KEY is required when EMAIL_MODE=resend',
      );
    }

    const from = process.env.EMAIL_FROM?.trim();

    if (!from) {
      throw new InternalServerErrorException(
        'EMAIL_FROM is required when EMAIL_MODE=resend',
      );
    }

    const replyTo =
      input.replyTo?.trim() || process.env.EMAIL_REPLY_TO?.trim() || undefined;
    const resend = new Resend(resendApiKey);

    try {
      const basePayload = {
        to: input.to,
        from,
        subject: input.subject,
        ...(replyTo ? { replyTo } : {}),
        ...(input.attachments?.length
          ? { attachments: input.attachments.map(toResendAttachment) }
          : {}),
      };
      const payload: CreateEmailOptions = input.html
        ? {
            ...basePayload,
            html: input.html,
            ...(input.text ? { text: input.text } : {}),
          }
        : {
            ...basePayload,
            text: input.text ?? '',
          };

      const { data, error } = await resend.emails.send(
        payload,
        ...(input.idempotencyKey
          ? [{ idempotencyKey: input.idempotencyKey }]
          : []),
      );

      if (error) {
        this.logger.error(`Resend refused an email: ${error.name}`);
        throw REJECTED_STATUSES.includes(error.statusCode ?? 0)
          ? new EmailRejectedError(getErrorMessage(error))
          : new InternalServerErrorException('Unable to send email');
      }

      return {
        messageId: data?.id ?? null,
        provider: 'resend',
        sent: true,
      };
    } catch (error) {
      if (error instanceof InternalServerErrorException) {
        throw error;
      }

      this.logger.error(`Resend is unreachable: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException('Unable to send email');
    }
  }
}

function toResendAttachment(attachment: EmailAttachment) {
  return {
    filename: attachment.filename,
    contentType: attachment.contentType,
    content: Buffer.isBuffer(attachment.content)
      ? attachment.content.toString('base64')
      : attachment.content,
  };
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }

  return 'unknown provider error';
}
