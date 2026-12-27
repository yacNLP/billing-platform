import { ConflictException, Injectable } from '@nestjs/common';
import { StripeAccount } from '@prisma/client';
import type Stripe from 'stripe';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { getFrontendUrl } from '../config/env';
import { cancelRefund, RESERVED_REFUND } from '../payments/refund-states';
import { PrismaService } from '../prisma.service';
import { StripeAccountResponseDto } from './dto/stripe-account-response.dto';
import { OpenCheckoutsService } from './open-checkouts.service';
import { StripeClient } from './stripe-client.service';

const UNKNOWN_REFUND =
  'Stripe was disconnected before it confirmed this refund: check it in Stripe';

/** The Stripe account that receives the money of the current company. */
@Injectable()
export class StripeAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly stripe: StripeClient,
    private readonly openCheckouts: OpenCheckoutsService,
  ) {}

  async find(): Promise<StripeAccountResponseDto> {
    return this.toResponse(await this.current());
  }

  /** The address where the company fills in, or completes, its account. */
  async startOnboarding(): Promise<{ url: string }> {
    const account = await this.getOrCreate();
    const returnUrl = `${getFrontendUrl()}/settings?stripe=`;
    const { url } = await this.stripe.ask('account link', (api) =>
      api.accountLinks.create({
        account: account.stripeAccountId,
        type: 'account_onboarding',
        refresh_url: `${returnUrl}refresh`,
        return_url: `${returnUrl}return`,
      }),
    );

    return { url };
  }

  /** Reads the state of the account again, after a return from Stripe. */
  async refresh(): Promise<StripeAccountResponseDto> {
    const account = await this.current();

    if (!account || account.disconnectedAt) {
      return this.toResponse(account);
    }

    const remote = await this.stripe.ask('account', (api) =>
      api.accounts.retrieve(account.stripeAccountId),
    );

    return this.toResponse(await this.save(remote));
  }

  save(remote: Stripe.Account): Promise<StripeAccount> {
    return this.prisma.stripeAccount.update({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        stripeAccountId: remote.id,
      },
      data: {
        chargesEnabled: remote.charges_enabled ?? false,
        payoutsEnabled: remote.payouts_enabled ?? false,
        detailsSubmitted: remote.details_submitted ?? false,
      },
    });
  }

  /**
   * Stops the online payments. The Stripe account belongs to the company, which
   * keeps it with its money. The payments in progress are still followed.
   */
  async disconnect(): Promise<StripeAccountResponseDto> {
    const tenantId = this.tenantContext.getTenantId();
    const { count } = await this.prisma.$transaction(async (tx) => {
      const result = await tx.stripeAccount.updateMany({
        where: { tenantId, disconnectedAt: null },
        data: { disconnectedAt: new Date() },
      });

      if (result.count > 0) {
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.PaymentAccountDisconnected,
            entityType: AuditLogEntityType.TenantSettings,
          },
        ]);
      }

      return result;
    });

    if (count > 0) {
      await this.openCheckouts.closeAll(tenantId);
    }

    return this.find();
  }

  /**
   * The company removed RevenueOps in Stripe, which answers nothing more about
   * this account: another one can be connected. What was still in progress is
   * only visible in Stripe, so the company records it by hand.
   */
  async revoke(): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.stripeAccount.deleteMany({
        where: { tenantId },
      });
      await tx.stripeCustomer.deleteMany({ where: { tenantId } });
      await tx.onlinePayment.updateMany({
        where: { tenantId, status: { in: ['OPEN', 'PROCESSING'] } },
        data: { status: 'CANCELED' },
      });

      // Nothing says that their money left: the company looks in Stripe, then
      // records those that did, with their date.
      for (const refund of await tx.refund.findMany({
        where: { tenantId, ...RESERVED_REFUND },
        orderBy: { id: 'asc' },
      })) {
        await cancelRefund(tx, this.auditLogs, refund, UNKNOWN_REFUND);
      }

      if (count > 0) {
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.PaymentAccountDisconnected,
            entityType: AuditLogEntityType.TenantSettings,
          },
        ]);
      }
    });
  }

  private async getOrCreate(): Promise<StripeAccount> {
    const tenantId = this.tenantContext.getTenantId();
    const existing = await this.current();

    if (existing && existing.isLive !== this.stripe.isLive) {
      throw new ConflictException(
        'This company is connected to the other mode of Stripe',
      );
    }

    if (existing) {
      return this.connect(existing);
    }

    const settings = await this.prisma.tenantSettings.findUnique({
      where: { tenantId },
      select: { companyName: true, billingEmail: true, country: true },
    });
    const country = settings?.country.trim().toUpperCase() ?? '';
    const remote = await this.stripe.ask('account creation', (api) =>
      api.accounts.create({
        // The company deals with Stripe directly: its dashboard, its fees, and
        // its own responsibility for the disputes.
        controller: {
          fees: { payer: 'account' },
          losses: { payments: 'stripe' },
          requirement_collection: 'stripe',
          stripe_dashboard: { type: 'full' },
        },
        country: /^[A-Z]{2}$/.test(country) ? country : undefined,
        email: settings?.billingEmail,
        business_profile: settings ? { name: settings.companyName } : undefined,
        metadata: { tenantId },
      }),
    );

    return this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const connected = await tx.stripeAccount.findUnique({
        where: { tenantId },
      });

      if (connected) {
        return connected;
      }

      await this.recordConnection(tx);
      return tx.stripeAccount.create({
        data: {
          tenantId,
          stripeAccountId: remote.id,
          isLive: this.stripe.isLive,
        },
      });
    });
  }

  private async connect(account: StripeAccount): Promise<StripeAccount> {
    if (!account.disconnectedAt) {
      return account;
    }

    return this.prisma.$transaction(async (tx) => {
      await this.recordConnection(tx);
      return tx.stripeAccount.update({
        where: { id: account.id },
        data: { disconnectedAt: null },
      });
    });
  }

  private recordConnection(
    tx: Parameters<AuditLogsService['recordIn']>[0],
  ): Promise<void> {
    return this.auditLogs.recordIn(tx, [
      {
        action: AuditLogAction.PaymentAccountConnected,
        entityType: AuditLogEntityType.TenantSettings,
      },
    ]);
  }

  private current(): Promise<StripeAccount | null> {
    return this.prisma.stripeAccount.findUnique({
      where: { tenantId: this.tenantContext.getTenantId() },
    });
  }

  private toResponse(account: StripeAccount | null): StripeAccountResponseDto {
    const connected = account?.disconnectedAt ? null : account;

    return {
      isAvailable: this.stripe.isEnabled,
      isTestMode: !this.stripe.isLive,
      isConnected: connected !== null,
      stripeAccountId: connected?.stripeAccountId ?? null,
      detailsSubmitted: connected?.detailsSubmitted ?? false,
      chargesEnabled: connected?.chargesEnabled ?? false,
      payoutsEnabled: connected?.payoutsEnabled ?? false,
    };
  }
}
