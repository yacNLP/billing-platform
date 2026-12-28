import { Injectable } from '@nestjs/common';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { TenantContext } from '../common/tenant/tenant.context';
import { Locale, LOCALES } from '../email/email-template';
import { PrismaService } from '../prisma.service';
import { TenantSettingsService } from '../tenant-settings/tenant-settings.service';
import { EmailWordingDto } from './dto/email-wording.dto';
import {
  checkWording,
  DEFAULT_WORDINGS,
  Wording,
  WORDING_KINDS,
  WORDING_VARIABLES,
  WordingKind,
} from './email-wordings';
import {
  CustomWordings,
  EmailContext,
  invoiceEmail,
  invoiceReminderEmail,
} from './invoice-emails';

const DAY_MS = 24 * 60 * 60 * 1000;

export type EmailWordingResponse = Wording & {
  kind: WordingKind;
  locale: Locale;
  /** False while the company keeps the default text. */
  isCustom: boolean;
  updatedAt: Date | null;
  default: Wording;
};

@Injectable()
export class EmailWordingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly tenantSettings: TenantSettingsService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async findAll(): Promise<{
    variables: readonly string[];
    wordings: EmailWordingResponse[];
  }> {
    const rows = await this.prisma.emailWording.findMany({
      where: { tenantId: this.tenantContext.getTenantId() },
    });
    const wordings = LOCALES.flatMap((locale) =>
      WORDING_KINDS.map((kind) => {
        const custom = rows.find(
          (row) => row.kind === kind && row.locale === locale,
        );
        const initial = DEFAULT_WORDINGS[locale][kind];

        return {
          kind,
          locale,
          subject: custom ? custom.subject : initial.subject,
          text: custom?.text ?? initial.text,
          isCustom: custom !== undefined,
          updatedAt: custom?.updatedAt ?? null,
          default: initial,
        };
      }),
    );

    return { variables: WORDING_VARIABLES, wordings };
  }

  /** What the company wrote, for its next emails in a language. */
  async findCustom(locale: Locale): Promise<CustomWordings> {
    const rows = await this.prisma.emailWording.findMany({
      where: { tenantId: this.tenantContext.getTenantId(), locale },
      select: { kind: true, subject: true, text: true },
    });

    return Object.fromEntries(
      rows.map(({ kind, ...wording }) => [kind, wording]),
    );
  }

  async save(
    kind: WordingKind,
    locale: Locale,
    dto: EmailWordingDto,
  ): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    const wording = checkWording(kind, toWording(dto));

    await this.prisma.$transaction(async (tx) => {
      await tx.emailWording.upsert({
        where: { tenantId_kind_locale: { tenantId, kind, locale } },
        create: { tenantId, kind, locale, ...wording },
        update: wording,
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.EmailWordingUpdated,
          entityType: AuditLogEntityType.TenantSettings,
          metadata: { kind, locale },
        },
      ]);
    });
  }

  /** Back to the default text. Does nothing when it is already there. */
  async reset(kind: WordingKind, locale: Locale): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.emailWording.deleteMany({
        where: { tenantId, kind, locale },
      });

      if (count > 0) {
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.EmailWordingReset,
            entityType: AuditLogEntityType.TenantSettings,
            metadata: { kind, locale },
          },
        ]);
      }
    });
  }

  /** The email as the customers would get it, about an invoice made up here. */
  async preview(kind: WordingKind, locale: Locale, dto: EmailWordingDto) {
    const [{ companyName }, saved] = await Promise.all([
      this.tenantSettings.getCurrentTenantSettingsEntity(),
      this.findCustom(locale),
    ]);
    const isLate = kind === 'reminder_after_due';
    const dueAt = new Date(Date.now() + (isLate ? -7 : 7) * DAY_MS);
    const context: EmailContext = {
      locale,
      sender: companyName,
      customerName: locale === 'fr' ? 'Client Exemple' : 'Sample Customer',
      invoice: {
        invoiceNumber: 'INV-0000',
        amountDue: 120_000,
        amountPaid: 0,
        amountCredited: 0,
        currency: 'EUR',
        issuedAt: new Date(dueAt.getTime() - 30 * DAY_MS),
        dueAt,
      },
      wordings: { ...saved, [kind]: checkWording(kind, toWording(dto)) },
      // Reserved for addresses that do not exist: there is nothing to open.
      payUrl: 'https://example.invalid/',
    };

    return kind === 'invoice' || kind === 'signature'
      ? invoiceEmail(context, null)
      : invoiceReminderEmail(context);
  }
}

function toWording({ subject, text }: EmailWordingDto): Wording {
  return { subject: subject ?? null, text };
}
