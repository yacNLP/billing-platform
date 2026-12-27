import { INestApplication } from '@nestjs/common';
import { EmailService } from '../../src/email/email.service';
import { SendEmailInput } from '../../src/email/email.types';
import { waitFor } from './e2e-wait';

/** Receives the emails that the application hands to the provider. */
export class Mailbox {
  private readonly emails: SendEmailInput[] = [];

  constructor(app: INestApplication) {
    jest
      .spyOn(app.get(EmailService), 'sendEmail')
      .mockImplementation((input) => {
        this.emails.push(input);
        return Promise.resolve({
          messageId: `message-${this.emails.length}`,
          provider: 'resend',
          sent: true,
        });
      });
  }

  to(email: string): SendEmailInput[] {
    return this.emails.filter(({ to }) => to === email);
  }

  /** The token of the last link to this page. Emails follow the response. */
  async linkToken(email: string, page: string): Promise<string> {
    let token = '';
    await waitFor(() => {
      const tokens = this.to(email).flatMap(({ text }) => {
        const match = text?.match(
          new RegExp(`/${page}\\?token=([a-f0-9]{64})`),
        );
        return match ? [match[1]] : [];
      });
      expect(tokens.length).toBeGreaterThan(0);
      token = tokens[tokens.length - 1];
    });

    return token;
  }
}
