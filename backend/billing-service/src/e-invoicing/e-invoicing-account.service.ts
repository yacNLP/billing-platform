import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { EInvoiceFlowStatus, EInvoicingAccount } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { getSellerContext } from '../invoices/invoice-snapshot';
import { PrismaService } from '../prisma.service';
import { SaveEInvoicingAccountDto } from './dto/e-invoicing-account.dto';
import type { EInvoicingResponse } from './dto/e-invoicing-response.dto';
import {
  PlatformClient,
  PlatformCredentials,
  PlatformError,
} from './platform-client.service';
import { missingFromSeller } from './readiness';
import { open, seal } from '../common/secret-box';

@Injectable()
export class EInvoicingAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly platform: PlatformClient,
  ) {}

  async find(): Promise<EInvoicingResponse> {
    const tenantId = this.tenantContext.getTenantId();
    const { settings } = this.platform;
    const [account, seller, customersToComplete] = await Promise.all([
      this.prisma.eInvoicingAccount.findUnique({ where: { tenantId } }),
      getSellerContext(this.prisma, tenantId),
      this.prisma.customer.count({
        where: {
          tenantId,
          anonymizedAt: null,
          OR: [
            { addressLine1: null },
            { postalCode: null },
            { city: null },
            { country: null },
            { country: 'FR', siren: null },
          ],
        },
      }),
    ]);

    return {
      platform: settings && {
        name: settings.platformName,
        isLive: settings.isLive,
      },
      account: account && {
        clientId: account.clientId,
        organizationId: account.organizationId,
        electronicAddress: account.electronicAddress,
        isAutomatic: account.isAutomatic,
        sendsFrom: account.sendsFrom,
        lastSyncAt: account.lastSyncAt,
      },
      missing: missingFromSeller(seller),
      customersToComplete,
    };
  }

  /** Saves the account once the platform accepted its credentials. */
  async save(dto: SaveEInvoicingAccountDto): Promise<EInvoicingResponse> {
    const tenantId = this.tenantContext.getTenantId();
    const { secretKey } = this.platform.connection;
    const [saved, { seller }] = await Promise.all([
      this.prisma.eInvoicingAccount.findUnique({ where: { tenantId } }),
      getSellerContext(this.prisma, tenantId),
    ]);

    if (!seller.siren) {
      throw new ConflictException(
        'Add the SIREN of the company to its settings first',
      );
    }

    if (
      dto.electronicAddress &&
      !dto.electronicAddress.startsWith(seller.siren)
    ) {
      throw new BadRequestException(
        'The electronic address must start with the SIREN of the company',
      );
    }

    // A secret belongs to its identifier: another one needs its own.
    if (!dto.clientSecret && saved?.clientId !== dto.clientId) {
      throw new BadRequestException('clientSecret is required');
    }

    const clientSecret =
      dto.clientSecret ?? open(saved!.clientSecret, secretKey, tenantId);
    await this.checkCredentials({
      clientId: dto.clientId,
      clientSecret,
      organizationId: dto.organizationId ?? null,
    });
    const now = new Date();
    const data = {
      clientId: dto.clientId,
      clientSecret: seal(clientSecret, secretKey, tenantId),
      organizationId: dto.organizationId ?? null,
      electronicAddress: dto.electronicAddress ?? null,
      isAutomatic: dto.isAutomatic,
    };

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const current = await tx.eInvoicingAccount.findUnique({
        where: { tenantId },
      });
      // What happened while the company was disconnected is read again.
      const { _min } = await tx.eInvoiceFlow.aggregate({
        where: { tenantId, status: { not: EInvoiceFlowStatus.QUEUED } },
        _min: { createdAt: true },
      });
      await tx.eInvoicingAccount.upsert({
        where: { tenantId },
        create: {
          ...data,
          tenantId,
          sendsFrom: now,
          syncedUntil: _min.createdAt ?? now,
        },
        update: {
          ...data,
          // The past is not sent because somebody checks a box today.
          ...(dto.isAutomatic && !current?.isAutomatic && { sendsFrom: now }),
        },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: current
            ? AuditLogAction.EInvoicingUpdated
            : AuditLogAction.EInvoicingConnected,
          entityType: AuditLogEntityType.EInvoicing,
          metadata: {
            isAutomatic: dto.isAutomatic,
            hasNewSecret: Boolean(dto.clientSecret),
          },
        },
      ]);
    });

    return this.find();
  }

  /** Forgets the credentials. The documents and their history stay. */
  async disconnect(): Promise<EInvoicingResponse> {
    const tenantId = this.tenantContext.getTenantId();

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.eInvoicingAccount.deleteMany({
        where: { tenantId },
      });

      if (count > 0) {
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.EInvoicingDisconnected,
            entityType: AuditLogEntityType.EInvoicing,
          },
        ]);
      }
    });

    return this.find();
  }

  credentialsOf(account: EInvoicingAccount): PlatformCredentials {
    return {
      clientId: account.clientId,
      clientSecret: open(
        account.clientSecret,
        this.platform.connection.secretKey,
        account.tenantId,
      ),
      organizationId: account.organizationId,
    };
  }

  private async checkCredentials(
    credentials: PlatformCredentials,
  ): Promise<void> {
    try {
      await this.platform.check(credentials);
    } catch (error: unknown) {
      if (!(error instanceof PlatformError)) {
        throw error;
      }

      if (error.kind === 'unavailable') {
        throw new BadGatewayException(
          'The e-invoicing platform does not answer. Try again later.',
        );
      }

      throw new BadRequestException(
        'The e-invoicing platform refused these credentials',
      );
    }
  }
}
