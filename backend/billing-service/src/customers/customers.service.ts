import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { Customer, Prisma } from '@prisma/client';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { Paginated } from '../common/dto/paginated.type';
import { errorMessage } from '../common/error.util';
import { CustomersQueryDto } from './dto/customers-query.dto';
import { TenantContext } from 'src/common/tenant/tenant.context';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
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
      ...(search && {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };

    const total = await this.prisma.customer.count({ where });

    const orderOption = sortBy ? { [sortBy]: order ?? 'asc' } : undefined;

    const data = await this.prisma.customer.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: orderOption,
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

  async create(data: { name: string; email: string }): Promise<Customer> {
    const tenantId = this.tenantContext.getTenantId();
    try {
      const customer = await this.prisma.customer.create({
        data: {
          ...data,
          tenantId,
        },
      });
      this.logger.log(`Created customer with id=${customer.id}`);
      await this.auditLogs.record({
        action: AuditLogAction.CustomerCreated,
        entityType: AuditLogEntityType.Customer,
        entityId: customer.id,
        metadata: {
          customerName: customer.name,
          customerEmail: customer.email,
        },
      });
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
      const customer = await this.prisma.customer.update({
        where: {
          id,
          tenantId,
        },
        data,
      });
      this.logger.log(`updated customer id=${id}`);
      await this.auditLogs.record({
        action: AuditLogAction.CustomerUpdated,
        entityType: AuditLogEntityType.Customer,
        entityId: customer.id,
        metadata: {
          customerName: customer.name,
          customerEmail: customer.email,
          changedFields: Object.keys(data),
        },
      });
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
      const customer = await this.prisma.customer.delete({
        where: {
          id,
          tenantId,
        },
      });
      this.logger.log(`deleted customer id=${id}`);
      await this.auditLogs.record({
        action: AuditLogAction.CustomerDeleted,
        entityType: AuditLogEntityType.Customer,
        entityId: id,
        metadata: {
          customerName: customer.name,
          customerEmail: customer.email,
        },
      });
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
