import { Injectable } from '@nestjs/common';
import { InvoiceStatus } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { TenantContext } from '../common/tenant/tenant.context';
import { toLocale } from '../email/email-template';
import { remainingAmount } from '../invoices/invoice-settlement';
import { OnlinePaymentsService } from '../online-payments/online-payments.service';
import { PaymentMethodSetupsService } from '../online-payments/payment-method-setups.service';
import { PrismaService } from '../prisma.service';
import { PortalOverviewDto, UpdatePortalProfileDto } from './dto/portal.dto';
import { endPortalAccess, portalUrl } from './portal-access';

/** The customer themselves: their details, what they owe, how they pay. */
@Injectable()
export class PortalProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly payments: OnlinePaymentsService,
    private readonly methodSetups: PaymentMethodSetupsService,
  ) {}

  async getOverview(id: number): Promise<PortalOverviewDto> {
    // Back from the page of Stripe, before its event.
    await this.methodSetups.refresh(id);
    const tenantId = this.tenantContext.getTenantId();
    const [customer, settings, balances, account, autoPay] = await Promise.all([
      this.prisma.customer.findFirstOrThrow({ where: { id, tenantId } }),
      this.prisma.tenantSettings.findUniqueOrThrow({ where: { tenantId } }),
      this.getBalances(tenantId, id),
      this.payments.findActiveAccount(),
      this.payments.findAutoPay(id),
    ]);

    return {
      company: {
        key: settings.portalKey ?? '',
        name: settings.companyName,
        email: settings.billingEmail,
        phone: settings.phone,
      },
      customer: {
        name: customer.name,
        email: customer.email,
        siren: customer.siren,
        vatNumber: customer.vatNumber,
        addressLine1: customer.addressLine1,
        addressLine2: customer.addressLine2,
        postalCode: customer.postalCode,
        city: customer.city,
        country: customer.country,
        locale: toLocale(customer.locale),
      },
      canCancelSubscriptions: settings.canCustomersCancel,
      balances,
      payment: {
        isAvailable: account !== null,
        isTestMode: account !== null && !account.isLive,
        autoPay: {
          isEnabled: autoPay.isAutoPayEnabled,
          method: autoPay.paymentMethodLabel,
          since: autoPay.autoPaySince,
        },
      },
    };
  }

  async update(
    id: number,
    dto: UpdatePortalProfileDto,
  ): Promise<PortalOverviewDto> {
    const tenantId = this.tenantContext.getTenantId();
    await this.prisma.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id, tenantId, anonymizedAt: null },
        data: dto,
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.CustomerUpdated,
          entityType: AuditLogEntityType.Customer,
          entityId: id,
          metadata: { changedFields: Object.keys(dto) },
        },
      ]);
    });

    return this.getOverview(id);
  }

  async closeAllSessions(customerId: number): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    await this.prisma.$transaction((tx) =>
      endPortalAccess(tx, { tenantId, customerId }),
    );
  }

  async changePaymentMethod(id: number): Promise<{ url: string }> {
    const tenantId = this.tenantContext.getTenantId();
    const [customer, settings] = await Promise.all([
      this.prisma.customer.findFirstOrThrow({ where: { id, tenantId } }),
      this.prisma.tenantSettings.findUniqueOrThrow({ where: { tenantId } }),
    ]);

    return this.methodSetups.start(
      customer,
      (result) => `${portalUrl(settings)}/account?method=${result}`,
    );
  }

  stopAutoPay(id: number): Promise<void> {
    return this.payments.stopAutoPay(id);
  }

  private async getBalances(
    tenantId: number,
    customerId: number,
  ): Promise<PortalOverviewDto['balances']> {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        tenantId,
        customerId,
        status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE] },
      },
      select: {
        currency: true,
        dueAt: true,
        amountDue: true,
        amountPaid: true,
        amountCredited: true,
      },
    });
    const now = new Date();
    const balances = new Map<string, PortalOverviewDto['balances'][number]>();

    for (const invoice of invoices) {
      const { currency, dueAt } = invoice;
      const remaining = remainingAmount(invoice);

      if (remaining <= 0) {
        continue;
      }

      const balance = balances.get(currency) ?? {
        currency,
        amount: 0,
        overdueAmount: 0,
        invoices: 0,
      };
      balance.amount += remaining;
      balance.overdueAmount += dueAt < now ? remaining : 0;
      balance.invoices += 1;
      balances.set(currency, balance);
    }

    return [...balances.values()].sort((a, b) =>
      a.currency.localeCompare(b.currency),
    );
  }
}
