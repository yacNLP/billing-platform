import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma, TenantSettings, VatRegime } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { EmailVerificationService } from '../auth/email-verification.service';
import { areEmailsEnabled, getBillingJobsCron } from '../config/env';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import {
  isVatNumber,
  toCountryCode,
} from '../common/validation/legal-identity.decorator';
import { PLACEHOLDER_BILLING_EMAIL } from './default-settings';
import { DEFAULT_PAYMENT_TERMS_DAYS } from './payment-terms';
import {
  endPortalAccess,
  newPortalKey,
  portalUrl,
} from '../portal/portal-access';
import { DEFAULT_CURRENCY, getTenantCurrency } from './tenant-currency';
import { TenantSettingsResponseDto } from './dto/tenant-settings-response.dto';
import { UpdateTenantSettingsDto } from './dto/update-tenant-settings.dto';

@Injectable()
export class TenantSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly emailVerification: EmailVerificationService,
  ) {}

  async findCurrentTenantSettings(): Promise<TenantSettingsResponseDto> {
    const settings = await this.getCurrentTenantSettingsEntity();

    return this.toResponse(settings);
  }

  async getCurrentTenantSettingsEntity(): Promise<TenantSettings> {
    const tenantId = this.tenantContext.getTenantId();

    return this.getOrCreateDefaultSettings(tenantId);
  }

  async upsertCurrentTenantSettings(
    dto: UpdateTenantSettingsDto,
  ): Promise<TenantSettingsResponseDto> {
    const tenantId = this.tenantContext.getTenantId();

    const settings = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      await this.assertCurrencyCanChange(tx, tenantId, dto.defaultCurrency);
      const previous = await tx.tenantSettings.findUnique({
        where: { tenantId },
      });
      const { isAutoSendEnabled, reminderDays, ...fields } = dto;
      const automation = automationChanges(previous, {
        isAutoSendEnabled,
        reminderDays,
      });

      const opensPortal = fields.isPortalEnabled && !previous?.isPortalEnabled;

      if (
        automation.autoSendInvoicesSince ||
        automation.reminderDays?.length ||
        opensPortal
      ) {
        // The emails leave in the name of the company: somebody answers for it.
        await this.emailVerification.assertVerified(
          this.tenantContext.getActorUserId(),
        );
      }

      const portal = fields.isPortalEnabled
        ? { portalKey: previous?.portalKey ?? newPortalKey() }
        : {};
      const settings = await tx.tenantSettings.upsert({
        where: { tenantId },
        create: { tenantId, ...fields, ...automation, ...portal },
        update: { ...fields, ...automation, ...portal },
      });

      if (previous?.isPortalEnabled && !settings.isPortalEnabled) {
        await endPortalAccess(tx, { tenantId });
      }

      assertLegalIdentity(settings);
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.TenantSettingsUpdated,
          entityType: AuditLogEntityType.TenantSettings,
          entityId: settings.id,
          metadata: {
            changedFields: Object.keys(dto),
          },
        },
      ]);

      return settings;
    });

    return this.toResponse(settings);
  }

  /** The amounts already recorded would not mean the same thing any more. */
  private async assertCurrencyCanChange(
    tx: Prisma.TransactionClient,
    tenantId: number,
    currency: string,
  ): Promise<void> {
    if (currency === (await getTenantCurrency(tx, tenantId))) {
      return;
    }

    const plans = await tx.plan.count({
      where: { tenantId, deletedAt: null, currency: { not: currency } },
    });

    if (plans > 0) {
      throw new ConflictException(
        'The currency cannot change while the workspace has plans in another one',
      );
    }
  }

  private async getOrCreateDefaultSettings(
    tenantId: number,
  ): Promise<TenantSettings> {
    const existingSettings = await this.prisma.tenantSettings.findUnique({
      where: { tenantId },
    });

    if (existingSettings) {
      return existingSettings;
    }

    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { name: true },
    });

    return this.prisma.tenantSettings.create({
      data: {
        tenantId,
        companyName: tenant.name,
        billingEmail: PLACEHOLDER_BILLING_EMAIL,
        addressLine1: '',
        city: '',
        postalCode: '',
        country: '',
        defaultCurrency: DEFAULT_CURRENCY,
        paymentTerms: DEFAULT_PAYMENT_TERMS_DAYS,
      },
    });
  }

  private toResponse(settings: TenantSettings): TenantSettingsResponseDto {
    return {
      id: settings.id,
      companyName: settings.companyName,
      logoUrl: settings.logoUrl,
      billingEmail: settings.billingEmail,
      phone: settings.phone,
      addressLine1: settings.addressLine1,
      addressLine2: settings.addressLine2,
      city: settings.city,
      postalCode: settings.postalCode,
      country: toCountryCode(settings.country) ?? settings.country,
      iban: settings.iban,
      bic: settings.bic,
      taxId: settings.taxId,
      vatNumber: settings.vatNumber,
      siren: settings.siren,
      legalForm: settings.legalForm,
      shareCapital: settings.shareCapital,
      registerCity: settings.registerCity,
      vatRegime: settings.vatRegime,
      vatRate: settings.vatRate,
      isVatOnDebits: settings.isVatOnDebits,
      operationCategory: settings.operationCategory,
      latePaymentTerms: settings.latePaymentTerms,
      defaultCurrency: settings.defaultCurrency,
      paymentTerms: settings.paymentTerms,
      suspensionDecisionDays: settings.suspensionDecisionDays,
      invoiceFooter: settings.invoiceFooter,
      isAutoSendEnabled: settings.autoSendInvoicesSince !== null,
      reminderDays: settings.reminderDays,
      isPortalEnabled: settings.isPortalEnabled,
      portalUrl: portalUrl(settings),
      canCustomersCancel: settings.canCustomersCancel,
      areEmailsEnabled: areEmailsEnabled(),
      areJobsScheduled: getBillingJobsCron() !== null,
      createdAt: settings.createdAt,
      updatedAt: settings.updatedAt,
    };
  }
}

/**
 * What was already due before a change is left alone: turning the emails on must
 * not write to every customer about old invoices.
 */
function automationChanges(
  previous: TenantSettings | null,
  {
    isAutoSendEnabled,
    reminderDays,
  }: Pick<UpdateTenantSettingsDto, 'isAutoSendEnabled' | 'reminderDays'>,
) {
  const now = new Date();
  const wasEnabled = Boolean(previous?.autoSendInvoicesSince);
  const days = reminderDays && [...reminderDays].sort((a, b) => a - b);
  const haveDaysChanged =
    days !== undefined && days.join() !== (previous?.reminderDays ?? []).join();

  return {
    ...(isAutoSendEnabled !== undefined && isAutoSendEnabled !== wasEnabled
      ? { autoSendInvoicesSince: isAutoSendEnabled ? now : null }
      : {}),
    ...(haveDaysChanged ? { reminderDays: days, remindersSince: now } : {}),
  };
}

/** An invoice that mentions the VAT must also say who issues it. */
function assertLegalIdentity(settings: TenantSettings): void {
  if (!settings.vatRegime) {
    return;
  }

  const missing = Object.entries({
    SIREN: settings.siren,
    address: settings.addressLine1,
    'postal code': settings.postalCode,
    city: settings.city,
    country: settings.country,
  })
    .filter(([, value]) => !value?.trim())
    .map(([label]) => label);

  if (missing.length > 0) {
    throw new BadRequestException(
      `Needed to choose a VAT regime: ${missing.join(', ')}`,
    );
  }

  if (
    settings.vatRegime === VatRegime.STANDARD &&
    !isVatNumber((settings.vatNumber ?? '').replace(/[\s.-]/g, ''))
  ) {
    throw new BadRequestException(
      'A valid VAT number is needed to bill the VAT, like FR40303265045',
    );
  }
}
