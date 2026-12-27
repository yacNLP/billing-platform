import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { getTenantCurrency } from '../tenant-settings/tenant-currency';
import {
  type AccountingSettingsView,
  getAccountingSettings,
} from './accounting-settings';
import type {
  AccountingPeriodDto,
  CreateAccountingExportDto,
  UpdateAccountingSettingsDto,
} from './dto/accounting.dto';
import type { JournalEntry } from './journal-entries';
import { writeJournal } from './journal-file';
import { type Journal, JournalReader } from './journal-reader.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 366;
const READ_TIMEOUT_MS = 60_000;

const EXPORT_VIEW = {
  id: true,
  startsOn: true,
  endsOn: true,
  format: true,
  currency: true,
  entries: true,
  total: true,
  filename: true,
  sha256: true,
  createdAt: true,
  createdBy: { select: { id: true, email: true } },
} satisfies Prisma.AccountingExportSelect;

type StoredExport = Prisma.AccountingExportGetPayload<{
  select: typeof EXPORT_VIEW;
}>;
export type AccountingExportView = Omit<StoredExport, 'total'> & {
  /** Of the debits, and so of the credits. */
  total: number;
};

export type AccountBalance = {
  account: string;
  label: string;
  debit: number;
  credit: number;
};

export type AccountingPreview = {
  currency: string;
  entries: number;
  total: number;
  accounts: AccountBalance[];
  otherCurrencies: number;
  unknownFees: number;
  paidWithoutPayment: number;
  /** The last export of the same days, and whether it had the same entries. */
  lastExport: { id: number; createdAt: Date; isIdentical: boolean } | null;
};

type Prepared = Journal & {
  currency: string;
  settings: AccountingSettingsView;
  content: string;
  sha256: string;
};

/** The entries of the sales and of the money, for the accountant. */
@Injectable()
export class AccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly journalReader: JournalReader,
  ) {}

  getSettings(): Promise<AccountingSettingsView> {
    return getAccountingSettings(this.prisma, this.tenantContext.getTenantId());
  }

  async updateSettings(
    dto: UpdateAccountingSettingsDto,
  ): Promise<AccountingSettingsView> {
    const tenantId = this.tenantContext.getTenantId();
    const settings = { ...dto };

    return this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const before = await getAccountingSettings(tx, tenantId);
      await tx.accountingSettings.upsert({
        where: { tenantId },
        create: { tenantId, ...settings },
        update: settings,
      });
      const after = await getAccountingSettings(tx, tenantId);
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.AccountingSettingsUpdated,
          entityType: AuditLogEntityType.Workspace,
          metadata: { before, after },
        },
      ]);

      return after;
    });
  }

  async preview(period: AccountingPeriodDto): Promise<AccountingPreview> {
    const prepared = await this.prepare(period);
    const last = await this.prisma.accountingExport.findFirst({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        startsOn: new Date(period.from),
        endsOn: new Date(period.to),
        currency: prepared.currency,
      },
      orderBy: { id: 'desc' },
      select: { id: true, createdAt: true, entriesSha256: true },
    });

    return {
      currency: prepared.currency,
      entries: prepared.entries.length,
      total: totalOf(prepared.entries),
      accounts: balancesOf(prepared.entries),
      otherCurrencies: prepared.otherCurrencies,
      unknownFees: prepared.unknownFees,
      paidWithoutPayment: prepared.paidWithoutPayment,
      lastExport: last && {
        id: last.id,
        createdAt: last.createdAt,
        isIdentical: last.entriesSha256 === prepared.sha256,
      },
    };
  }

  /** Kept as it was given, to know later what the accountant received. */
  async create({
    format,
    ...period
  }: CreateAccountingExportDto): Promise<AccountingExportView> {
    const tenantId = this.tenantContext.getTenantId();
    const { content, currency, entries, settings, sha256 } =
      await this.prepare(period);

    if (entries.length === 0) {
      throw new BadRequestException(
        'There is nothing to export in this period',
      );
    }

    const file = Buffer.from(
      format === 'FEC'
        ? content
        : writeJournal(entries, settings, currency, format),
      'utf8',
    );
    const compressed = await promisify(gzip)(file);

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.accountingExport.create({
        data: {
          tenantId,
          startsOn: new Date(period.from),
          endsOn: new Date(period.to),
          format,
          currency,
          entries: entries.length,
          total: totalOf(entries),
          filename: `ecritures-${period.from}-${period.to}.${format === 'FEC' ? 'txt' : 'csv'}`,
          content: new Uint8Array(compressed),
          sha256: hash(file),
          entriesSha256: sha256,
          createdByUserId: this.tenantContext.getActorUserId(),
        },
        select: EXPORT_VIEW,
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.AccountingExported,
          entityType: AuditLogEntityType.Workspace,
          metadata: {
            exportId: created.id,
            ...period,
            format,
            entries: entries.length,
            sha256: created.sha256,
          },
        },
      ]);

      return toView(created);
    });
  }

  async findAll(): Promise<AccountingExportView[]> {
    const found = await this.prisma.accountingExport.findMany({
      where: { tenantId: this.tenantContext.getTenantId() },
      orderBy: { id: 'desc' },
      take: 50,
      select: EXPORT_VIEW,
    });

    return found.map(toView);
  }

  async download(id: number): Promise<StreamableFile> {
    const found = await this.prisma.accountingExport.findFirst({
      where: { id, tenantId: this.tenantContext.getTenantId() },
      select: { content: true, filename: true, format: true },
    });

    if (!found) {
      throw new NotFoundException(`Accounting export with id=${id} not found`);
    }

    return new StreamableFile(await promisify(gunzip)(found.content), {
      type: `${found.format === 'CSV' ? 'text/csv' : 'text/plain'}; charset=utf-8`,
      disposition: `attachment; filename="${found.filename}"`,
    });
  }

  /** Read at one instant, so that the entries agree with each other. */
  private async prepare({ from, to }: AccountingPeriodDto): Promise<Prepared> {
    const tenantId = this.tenantContext.getTenantId();
    const gte = new Date(from);
    const lt = new Date(new Date(to).getTime() + DAY_MS);
    const days = (lt.getTime() - gte.getTime()) / DAY_MS;

    if (days < 1) {
      throw new BadRequestException('The period ends before it starts');
    }

    if (days > MAX_DAYS) {
      throw new BadRequestException(
        'An accounting export covers a year at most',
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
        const settings = await getAccountingSettings(tx, tenantId);
        const currency = await getTenantCurrency(tx, tenantId);
        const journal = await this.journalReader.read(
          tx,
          tenantId,
          { gte, lt },
          currency,
          settings,
        );
        const content = writeJournal(
          journal.entries,
          settings,
          currency,
          'FEC',
        );

        return {
          ...journal,
          settings,
          currency,
          content,
          sha256: hash(content),
        };
      },
      { isolationLevel: 'RepeatableRead', timeout: READ_TIMEOUT_MS },
    );
  }
}

function hash(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

function toView({ total, ...stored }: StoredExport): AccountingExportView {
  return { ...stored, total: Number(total) };
}

function totalOf(entries: JournalEntry[]): number {
  return entries
    .flatMap(({ lines }) => lines)
    .reduce((sum, { debit }) => sum + debit, 0);
}

function balancesOf(entries: JournalEntry[]): AccountBalance[] {
  const balances = new Map<string, AccountBalance>();

  for (const line of entries.flatMap(({ lines }) => lines)) {
    const balance = balances.get(line.account) ?? {
      account: line.account,
      label: line.accountLabel,
      debit: 0,
      credit: 0,
    };
    balance.debit += line.debit;
    balance.credit += line.credit;
    balances.set(line.account, balance);
  }

  return [...balances.values()].sort((a, b) =>
    a.account.localeCompare(b.account),
  );
}
