import { BadRequestException, Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { CsvFormatError, parseCsv } from '../common/csv';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { assertVatTreatment } from './customers.service';
import { assertWithinLimits } from '../workspace-plan/workspace-limits';
import { CreateCustomerDto } from './dto/create-customer.dto';

const MAX_LINES = 5000;
/** The messages sent back: a wrong file has the same mistake everywhere. */
const MAX_PROBLEMS = 100;

type Field = Exclude<keyof CreateCustomerDto, 'areRemindersEnabled'>;

/** The names of the columns, without accents, spaces nor capitals. */
const COLUMNS: Record<Field, string[]> = {
  name: ['name', 'nom', 'client', 'customer', 'societe', 'raisonsociale'],
  email: ['email', 'mail', 'courriel', 'adresseemail', 'emailaddress'],
  siren: ['siren'],
  vatNumber: ['vatnumber', 'vat', 'tva', 'ntva', 'numerotva', 'numerodetva'],
  electronicAddress: ['electronicaddress', 'adresseelectronique'],
  addressLine1: ['address', 'adresse', 'addressline1', 'adresse1', 'rue'],
  addressLine2: ['addressline2', 'adresse2', 'complement', 'complementadresse'],
  postalCode: ['postalcode', 'codepostal', 'cp', 'zip', 'zipcode'],
  city: ['city', 'ville'],
  country: ['country', 'pays'],
  vatTreatment: ['vattreatment', 'regimetva'],
  locale: ['locale', 'language', 'langue'],
};

export type ImportProblem = { line: number; message: string };

export type ImportReport = {
  /** Customers of the file that are, or would be, created. */
  created: number;
  /** Already there, with the same email. They are left as they are. */
  existing: number;
  invalid: number;
  problems: ImportProblem[];
  /** Columns of the file that match nothing. */
  ignoredColumns: string[];
  isDryRun: boolean;
};

@Injectable()
export class CustomerImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /**
   * Adds the customers of a CSV file. A line that cannot be added is reported
   * and does not prevent the others: the same file, once corrected, can be
   * imported again.
   */
  async import(content: Buffer, isDryRun: boolean): Promise<ImportReport> {
    const { customers, problems, ignoredColumns } = readCustomers(content);
    const tenantId = this.tenantContext.getTenantId();

    const created = await this.prisma.$transaction(async (tx) => {
      // Two imports of the same file at once must not both count the customers.
      await lockTenant(tx, tenantId);
      const existing = await tx.customer.findMany({
        where: { tenantId },
        select: { email: true },
      });
      const emails = new Set(existing.map(({ email }) => toKey(email)));
      const data = customers
        .filter(({ email }) => !emails.has(toKey(email)))
        .map((customer) => ({ ...customer, tenantId }));
      await assertWithinLimits(tx, tenantId, { customers: data.length });

      if (isDryRun || data.length === 0) {
        return data.length;
      }

      const { count } = await tx.customer.createMany({
        data,
        skipDuplicates: true,
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.CustomersImported,
          entityType: AuditLogEntityType.Customer,
          metadata: { created: count },
        },
      ]);

      return count;
    });

    return {
      created,
      existing: customers.length - created,
      invalid: problems.length,
      problems: problems.slice(0, MAX_PROBLEMS),
      ignoredColumns,
      isDryRun,
    };
  }
}

function readCustomers(content: Buffer) {
  const [header, ...lines] = readLines(content);

  if (!header) {
    throw new BadRequestException('The file is empty');
  }

  const fields = header.values.map(findField);

  for (const field of ['name', 'email'] as const) {
    if (!fields.includes(field)) {
      throw new BadRequestException(
        `The first line must name the columns, with one called "${field}"`,
      );
    }
  }

  if (new Set(fields.filter(Boolean)).size < fields.filter(Boolean).length) {
    throw new BadRequestException('Two columns have the same meaning');
  }

  if (lines.length > MAX_LINES) {
    throw new BadRequestException(
      `A file can have ${MAX_LINES} customers at most`,
    );
  }

  const customers: CreateCustomerDto[] = [];
  const problems: ImportProblem[] = [];
  const firstLines = new Map<string, number>();

  for (const { line, values } of lines) {
    const customer = toCustomer(fields, values);
    const messages = findProblems(customer);
    const key = toKey(customer.email ?? '');
    const firstLine = firstLines.get(key);

    if (messages.length === 0 && firstLine !== undefined) {
      messages.push(`same email as line ${firstLine}`);
    }

    if (messages.length > 0) {
      problems.push({ line, message: messages.join(', ') });
      continue;
    }

    firstLines.set(key, line);
    customers.push(customer);
  }

  return {
    customers,
    problems,
    ignoredColumns: header.values.filter((_, index) => !fields[index]),
  };
}

function readLines(content: Buffer) {
  try {
    return parseCsv(content);
  } catch (error: unknown) {
    throw error instanceof CsvFormatError
      ? new BadRequestException(error.message)
      : error;
  }
}

function findField(column: string): Field | undefined {
  const name = column
    .normalize('NFD')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();

  return (Object.keys(COLUMNS) as Field[]).find((field) =>
    COLUMNS[field].includes(name),
  );
}

/** An empty cell is a missing value. */
function toCustomer(
  fields: (Field | undefined)[],
  values: string[],
): CreateCustomerDto {
  const entries = fields.flatMap((field, index) => {
    const value = values[index];

    return field && value ? [[field, normalize(field, value)]] : [];
  });

  return plainToInstance(
    CreateCustomerDto,
    Object.fromEntries(entries) as object,
  );
}

function normalize(field: Field, value: string): string {
  switch (field) {
    case 'country':
      return /^france$/i.test(value) ? 'FR' : value;
    case 'locale':
      return value.slice(0, 2).toLowerCase();
    case 'vatTreatment':
      return value.toUpperCase();
    default:
      return value;
  }
}

/** The same rules as for a customer created by hand. */
function findProblems(customer: CreateCustomerDto): string[] {
  const messages = validateSync(customer).flatMap(({ constraints }) =>
    Object.values(constraints ?? {}).slice(0, 1),
  );

  if (messages.length === 0) {
    try {
      assertVatTreatment(customer);
    } catch (error: unknown) {
      messages.push((error as Error).message);
    }
  }

  return messages;
}

function toKey(email: string): string {
  return email.trim().toLowerCase();
}
