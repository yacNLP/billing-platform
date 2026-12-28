import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type DocumentLogo,
  Prisma,
  type TenantSettings,
  VatTreatment,
} from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import type { Locale } from '../email/email-template';
import { renderDocument } from '../invoices/document-pdf';
import { snapshotOf, taxContextOf } from '../invoices/invoice-snapshot';
import { totalsOf, vatRateOf } from '../invoices/invoice-tax';
import { PrismaService } from '../prisma.service';
import { isReadableOnWhite } from './document-look';
import type {
  DocumentLookResponseDto,
  PreviewDocumentDto,
  UpdateDocumentLookDto,
} from './dto/document-look.dto';
import { readLogo } from './logo-image';
import { TenantSettingsService } from './tenant-settings.service';

const DAY_MS = 24 * 60 * 60 * 1000;

const EXAMPLES: Record<
  Locale,
  { number: string; buyer: string; street: string; lines: string[] }
> = {
  fr: {
    number: 'Aperçu',
    buyer: 'Client exemple',
    street: '1 rue de l’Exemple',
    lines: ['Abonnement mensuel, exemple', 'Prestation ponctuelle, exemple'],
  },
  en: {
    number: 'Preview',
    buyer: 'Example customer',
    street: '1 Example Street',
    lines: ['Monthly subscription, example', 'One-off service, example'],
  },
};

@Injectable()
export class DocumentLookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly tenantSettings: TenantSettingsService,
  ) {}

  async find(): Promise<DocumentLookResponseDto> {
    const settings = await this.tenantSettings.getCurrentTenantSettingsEntity();
    const { accentColor, paymentTermsText, documentNote, logoId } = settings;
    const logo =
      logoId === null
        ? null
        : await this.prisma.documentLogo.findUniqueOrThrow({
            where: { id: logoId, tenantId: settings.tenantId },
            select: { sha256: true, width: true, height: true },
          });

    return { accentColor, paymentTermsText, documentNote, logo };
  }

  async update(dto: UpdateDocumentLookDto): Promise<DocumentLookResponseDto> {
    assertReadable(dto);
    const { accentColor, paymentTermsText, documentNote } = dto;

    return this.change(Object.keys(dto), () =>
      Promise.resolve({ accentColor, paymentTermsText, documentNote }),
    );
  }

  async readLogo(): Promise<DocumentLogo> {
    const { logoId, tenantId } =
      await this.tenantSettings.getCurrentTenantSettingsEntity();
    const logo =
      logoId === null
        ? null
        : await this.prisma.documentLogo.findUnique({
            where: { id: logoId, tenantId },
          });

    if (!logo) {
      throw new NotFoundException('The company has no logo');
    }

    return logo;
  }

  async replaceLogo(file: Buffer): Promise<DocumentLookResponseDto> {
    const tenantId = this.tenantContext.getTenantId();
    const { content, ...image } = readLogo(file);
    const sha256 = createHash('sha256').update(content).digest('hex');

    return this.change(['logo'], async (tx) => {
      // The same picture sent again is the same row.
      const { id } = await tx.documentLogo
        .createMany({
          data: {
            tenantId,
            sha256,
            content: new Uint8Array(content),
            ...image,
          },
          skipDuplicates: true,
        })
        .then(() =>
          tx.documentLogo.findUniqueOrThrow({
            where: { tenantId_sha256: { tenantId, sha256 } },
            select: { id: true },
          }),
        );

      return { logoId: id };
    });
  }

  removeLogo(): Promise<DocumentLookResponseDto> {
    return this.change(['logo'], () => Promise.resolve({ logoId: null }));
  }

  async preview({
    locale = 'fr',
    ...draft
  }: PreviewDocumentDto): Promise<Buffer> {
    assertReadable(draft);
    const saved = await this.tenantSettings.getCurrentTenantSettingsEntity();
    const settings: TenantSettings = {
      ...saved,
      ...(Object.fromEntries(
        Object.entries(draft).filter(([, value]) => value !== undefined),
      ) as Partial<TenantSettings>),
    };
    const example = EXAMPLES[locale];
    const customer = {
      locale,
      name: example.buyer,
      email: 'client@example.com',
      addressLine1: example.street,
      addressLine2: null,
      postalCode: '75001',
      city: 'Paris',
      country: 'FR',
      siren: null,
      vatNumber: null,
      vatTreatment: VatTreatment.DOMESTIC,
    };
    const tax = taxContextOf(settings, customer);
    const lines = example.lines.map((description, index) => ({
      description,
      quantity: index + 1,
      unitAmount: 10_000,
      discountAmount: index * 1_000,
      amount: (index + 1) * 10_000 - index * 1_000,
      vatRate: vatRateOf(tax),
    }));
    const issuedAt = new Date();

    return renderDocument({
      kind: 'invoice',
      stamp: 'DRAFT',
      number: example.number,
      issuedAt,
      dueAt: new Date(issuedAt.getTime() + settings.paymentTerms * DAY_MS),
      periodStart: issuedAt,
      periodLastDay: new Date(issuedAt.getTime() + 29 * DAY_MS),
      currency: settings.defaultCurrency,
      snapshot: snapshotOf(settings, settings.companyName, customer),
      logo: settings.logoId === null ? null : await this.readLogo(),
      lines,
      totals: totalsOf(lines),
    });
  }

  /** An invoice is issued with the look before this change, or after it. */
  private async change(
    changedFields: string[],
    build: (
      tx: Prisma.TransactionClient,
    ) => Promise<Prisma.TenantSettingsUncheckedUpdateInput>,
  ): Promise<DocumentLookResponseDto> {
    const { id, tenantId } =
      await this.tenantSettings.getCurrentTenantSettingsEntity();

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      await tx.tenantSettings.update({ where: { id }, data: await build(tx) });
      await deleteUnusedLogos(tx, tenantId);
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.TenantSettingsUpdated,
          entityType: AuditLogEntityType.TenantSettings,
          entityId: id,
          metadata: { changedFields },
        },
      ]);
    });

    return this.find();
  }
}

function assertReadable({ accentColor }: UpdateDocumentLookDto): void {
  if (accentColor && !isReadableOnWhite(accentColor)) {
    throw new BadRequestException(
      'This color cannot be read on white paper: choose a darker one',
    );
  }
}

/** Keeps the logos printed on an issued document, for its PDF. */
async function deleteUnusedLogos(
  tx: Prisma.TransactionClient,
  tenantId: number,
): Promise<void> {
  await tx.$executeRaw`
    DELETE FROM "DocumentLogo" l
    WHERE l."tenantId" = ${tenantId}
      AND NOT EXISTS (
        SELECT 1 FROM "TenantSettings" s
        WHERE s."tenantId" = l."tenantId" AND s."logoId" = l."id"
      )
      AND NOT EXISTS (
        SELECT 1 FROM "Invoice" i
        WHERE i."tenantId" = l."tenantId"
          AND i."snapshot"->'look'->'logoId' = to_jsonb(l."id")
      )
      AND NOT EXISTS (
        SELECT 1 FROM "CreditNote" c
        WHERE c."tenantId" = l."tenantId"
          AND c."snapshot"->'look'->'logoId' = to_jsonb(l."id")
      )`;
}
