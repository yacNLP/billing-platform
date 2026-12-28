import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { endPortalAccess } from '../portal/portal-access';
import { RESERVED_REFUND } from '../payments/refund-states';
import { EMAIL_SUMMARY } from '../email/email-history';
import { PrismaService } from '../prisma.service';
import { Customer, InvoiceStatus, Prisma, VatTreatment } from '@prisma/client';
import { remainingAmount } from '../invoices/invoice-settlement';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { Paginated } from '../common/dto/paginated.type';
import { errorMessage } from '../common/error.util';
import { customerMatches, PLAN_SUMMARY } from '../common/linked-entities';
import { CustomersQueryDto } from './dto/customers-query.dto';
import { LIVE_STATUSES } from '../subscriptions/live-statuses';
import { lockTenant } from '../common/tenant/lock-tenant';
import { assertWithinLimits } from '../workspace-plan/workspace-limits';
import { TenantContext } from 'src/common/tenant/tenant.context';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

export type CustomerBalance = {
  currency: string;
  paid: number;
  due: number;
  /** The part of what is due whose date has passed. */
  overdue: number;
  /** Paid in excess, or credited after the payment. */
  toRefund: number;
};

export type CustomerSummary = {
  subscriptions: number;
  /** The most recent ones, 50 at most. */
  liveSubscriptions: Prisma.SubscriptionGetPayload<{
    include: { plan: typeof PLAN_SUMMARY };
  }>[];
  invoices: Record<InvoiceStatus, number>;
  balances: CustomerBalance[];
};

const MAX_EMAILS = 50;

@Injectable()
export class CustomersService {
  private readonly logger = new Logger(CustomersService.name);

  constructor(
    private prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async list(params: CustomersQueryDto): Promise<Paginated<Customer>> {
    const tenantId = this.tenantContext.getTenantId();
    const { page = 1, pageSize = 10, sortBy, order, search } = params;

    const skip = (page - 1) * pageSize;

    const where: Prisma.CustomerWhereInput = {
      tenantId,
      ...(search ? customerMatches(search) : {}),
    };

    const total = await this.prisma.customer.count({ where });

    // The id decides between equal values: without it, a customer could appear
    // on two pages, or on none.
    const orderBy: Prisma.CustomerOrderByWithRelationInput[] = [
      sortBy ? { [sortBy]: order ?? 'asc' } : { createdAt: order ?? 'desc' },
      { id: order ?? (sortBy ? 'asc' : 'desc') },
    ];

    const data = await this.prisma.customer.findMany({
      where,
      skip,
      take: pageSize,
      orderBy,
    });

    const totalPages = Math.ceil(total / pageSize);

    return { data, page, pageSize, total, totalPages };
  }

  async get(id: number): Promise<Customer> {
    const tenantId = this.tenantContext.getTenantId();
    const customer = await this.prisma.customer.findFirst({
      where: { id, tenantId },
    });

    if (!customer) {
      throw new NotFoundException(`Customer with id ${id} not found`);
    }
    return customer;
  }

  /** Computed on all the invoices, however many there are. */
  /** The last ones written to the customer, about their invoices or the portal. */
  async findEmails(id: number) {
    const tenantId = this.tenantContext.getTenantId();
    await this.get(id);

    return this.prisma.emailMessage.findMany({
      where: {
        tenantId,
        OR: [{ customerId: id }, { invoice: { customerId: id } }],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MAX_EMAILS,
      select: {
        ...EMAIL_SUMMARY,
        invoice: { select: { id: true, invoiceNumber: true } },
      },
    });
  }

  async getSummary(id: number): Promise<CustomerSummary> {
    const tenantId = this.tenantContext.getTenantId();
    await this.get(id);
    const where = { tenantId, customerId: id };
    const unpaid: { in: InvoiceStatus[] } = {
      in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE],
    };
    const amounts = {
      amountDue: true,
      amountPaid: true,
      amountCredited: true,
    } as const;

    const [subscriptions, liveSubscriptions, byStatus, late, reserved] =
      await Promise.all([
        this.prisma.subscription.count({ where }),
        this.prisma.subscription.findMany({
          where: { ...where, status: { in: LIVE_STATUSES } },
          orderBy: { id: 'desc' },
          take: 50,
          include: { plan: PLAN_SUMMARY },
        }),
        this.prisma.invoice.groupBy({
          by: ['currency', 'status'],
          where,
          _sum: amounts,
          _count: true,
        }),
        this.prisma.invoice.groupBy({
          by: ['currency'],
          where: { ...where, status: unpaid, dueAt: { lt: new Date() } },
          _sum: amounts,
        }),
        this.prisma.refund.groupBy({
          by: ['currency'],
          where: { tenantId, invoice: { customerId: id }, ...RESERVED_REFUND },
          _sum: { amount: true },
        }),
      ]);

    const invoices = { ISSUED: 0, PAID: 0, VOID: 0, OVERDUE: 0 };
    const balances = new Map<string, CustomerBalance>();

    for (const { currency, status, _sum, _count } of byStatus) {
      invoices[status] += _count;
      const balance = balances.get(currency) ?? {
        currency,
        paid: 0,
        due: 0,
        overdue: 0,
        toRefund: 0,
      };

      balance.paid += _sum.amountPaid ?? 0;

      if (unpaid.in.includes(status)) {
        balance.due += remainingOf(_sum);
      } else if (status === InvoiceStatus.PAID) {
        balance.toRefund = -remainingOf(_sum);
      }

      balances.set(currency, balance);
    }

    for (const { currency, _sum } of late) {
      const balance = balances.get(currency);

      if (balance) {
        balance.overdue = remainingOf(_sum);
      }
    }

    for (const { currency, _sum } of reserved) {
      const balance = balances.get(currency);

      if (balance) {
        // Asked, but not confirmed: this money is still here.
        balance.paid += _sum.amount ?? 0;
      }
    }

    return {
      subscriptions,
      liveSubscriptions,
      invoices,
      balances: [...balances.values()],
    };
  }

  async create(data: CreateCustomerDto): Promise<Customer> {
    assertVatTreatment(data);
    const tenantId = this.tenantContext.getTenantId();
    try {
      const customer = await this.prisma.$transaction(async (tx) => {
        await lockTenant(tx, tenantId);
        await assertWithinLimits(tx, tenantId, { customers: 1 });
        const customer = await tx.customer.create({
          data: {
            ...data,
            tenantId,
          },
        });
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.CustomerCreated,
            entityType: AuditLogEntityType.Customer,
            entityId: customer.id,
            metadata: {
              customerName: customer.name,
              customerEmail: customer.email,
            },
          },
        ]);

        return customer;
      });
      this.logger.log(`Created customer with id=${customer.id}`);
      return customer;
    } catch (e: unknown) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        this.logger.warn('duplicate customer email');
        throw new ConflictException('Email already exists');
      }

      this.logger.error(`create customer failed: ${errorMessage(e)}`);
      throw e;
    }
  }

  async update(id: number, data: UpdateCustomerDto): Promise<Customer> {
    const tenantId = this.tenantContext.getTenantId();
    try {
      const customer = await this.prisma.$transaction(async (tx) => {
        const previous = await tx.customer.findFirst({
          where: { id, tenantId },
          select: { email: true },
        });
        const customer = await tx.customer.update({
          where: {
            id,
            tenantId,
          },
          data,
        });

        if (customer.anonymizedAt) {
          throw new ConflictException('This customer was anonymized');
        }

        assertVatTreatment(customer);

        // Somebody else reads this address: the portal is opened again from it.
        if (previous && previous.email !== customer.email) {
          await endPortalAccess(tx, { tenantId, customerId: id });
        }

        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.CustomerUpdated,
            entityType: AuditLogEntityType.Customer,
            entityId: customer.id,
            metadata: {
              customerName: customer.name,
              customerEmail: customer.email,
              changedFields: Object.keys(data),
            },
          },
        ]);

        return customer;
      });
      this.logger.log(`updated customer id=${id}`);
      return customer;
    } catch (e: unknown) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002') {
          this.logger.warn('duplicate customer email');
          throw new ConflictException('Email already exists');
        }
        if (e.code === 'P2025') {
          this.logger.warn(`Customer ${id} not found`);
          throw new NotFoundException(`Customer ${id} not found`);
        }
      }

      this.logger.error(`update customer failed id=${id}: ${errorMessage(e)}`);
      throw e;
    }
  }

  async delete(id: number): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    try {
      await this.prisma.$transaction(async (tx) => {
        const customer = await tx.customer.delete({
          where: {
            id,
            tenantId,
          },
        });
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.CustomerDeleted,
            entityType: AuditLogEntityType.Customer,
            entityId: id,
            metadata: {
              customerName: customer.name,
              customerEmail: customer.email,
            },
          },
        ]);
      });
      this.logger.log(`deleted customer id=${id}`);
    } catch (e: unknown) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2025'
      ) {
        this.logger.warn(`Customer ${id} not found`);
        throw new NotFoundException(`Customer ${id} not found`);
      }

      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2003'
      ) {
        throw new ConflictException(
          'Customer cannot be deleted because it has subscriptions or invoices',
        );
      }

      this.logger.error(`delete customer failed id=${id}: ${errorMessage(e)}`);
      throw e;
    }
  }
}

type Sums = {
  amountDue: number | null;
  amountPaid: number | null;
  amountCredited: number | null;
};

function remainingOf({ amountDue, amountPaid, amountCredited }: Sums): number {
  return remainingAmount({
    amountDue: amountDue ?? 0,
    amountPaid: amountPaid ?? 0,
    amountCredited: amountCredited ?? 0,
  });
}

/** Without its number, the reverse charge has no legal ground. */
export function assertVatTreatment(
  customer: Pick<CreateCustomerDto, 'vatTreatment' | 'vatNumber'>,
): void {
  if (
    customer.vatTreatment === VatTreatment.REVERSE_CHARGE &&
    (!customer.vatNumber || customer.vatNumber.startsWith('FR'))
  ) {
    throw new BadRequestException(
      'The reverse charge needs the VAT number of another EU country',
    );
  }
}
