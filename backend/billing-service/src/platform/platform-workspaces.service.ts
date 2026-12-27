import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { activeGrant } from '../auth/support-grant';
import { lockTenant } from '../common/tenant/lock-tenant';
import { PrismaService } from '../prisma.service';
import { PlatformBillingService } from '../workspace-plan/platform-billing.service';
import { getWorkspaceAccess } from '../workspace-plan/workspace-access';
import { countUsage } from '../workspace-plan/workspace-limits';
import { SetWorkspacePlanDto, WorkspacesQueryDto } from './dto/platform.dto';
import { PlatformJournal } from './platform-journal.service';

const LONGEST_TRIAL_MS = 366 * 24 * 60 * 60 * 1000;

const SUMMARY = {
  id: true,
  name: true,
  createdAt: true,
  closedAt: true,
  settings: { select: { companyName: true } },
  plan: { include: { offer: { select: { id: true, name: true } } } },
  memberships: {
    where: { OR: [{ isOwner: true }, { role: 'ADMIN' }] },
    orderBy: [{ isOwner: 'desc' }, { id: 'asc' }],
    take: 1,
    select: { user: { select: { email: true, name: true } } },
  },
} satisfies Prisma.TenantSelect;

type Summary = Prisma.TenantGetPayload<{ select: typeof SUMMARY }>;

/**
 * The companies, for the staff: who they are, their plan and what does not work.
 * Never their customers nor their invoices: this needs the access that a company
 * gives to the support.
 */
@Injectable()
export class PlatformWorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: PlatformBillingService,
    private readonly journal: PlatformJournal,
  ) {}

  async findAll({ page, pageSize, search, status }: WorkspacesQueryDto) {
    const where: Prisma.TenantWhereInput = {
      ...(search && {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          {
            settings: {
              companyName: { contains: search, mode: 'insensitive' },
            },
          },
          {
            memberships: {
              some: {
                user: { email: { contains: search, mode: 'insensitive' } },
              },
            },
          },
        ],
      }),
      AND: statusFilter(status),
    };
    const [total, tenants] = await this.prisma.$transaction([
      this.prisma.tenant.count({ where }),
      this.prisma.tenant.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: SUMMARY,
      }),
    ]);

    return {
      data: tenants.map(toSummary),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async findOne(id: number) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      select: {
        ...SUMMARY,
        supportGrants: { orderBy: { expiresAt: 'desc' }, take: 1 },
        stripeAccount: {
          select: { chargesEnabled: true, disconnectedAt: true },
        },
      },
    });

    if (!tenant) {
      throw notFound(id);
    }

    const [usage, failedJobs, failedEmails, actions] = await Promise.all([
      countUsage(this.prisma, id),
      this.prisma.jobRun.count({
        where: { tenantId: id, status: 'FAILED' },
      }),
      this.prisma.emailMessage.count({
        where: { tenantId: id, status: 'FAILED' },
      }),
      this.prisma.platformAction.findMany({
        where: { tenantId: id },
        orderBy: { id: 'desc' },
        take: 20,
        select: {
          id: true,
          action: true,
          reason: true,
          createdAt: true,
          staffUser: { select: { id: true, email: true } },
        },
      }),
    ]);

    return {
      ...toSummary(tenant),
      usage,
      failedJobs,
      failedEmails,
      isPaidOnline: Boolean(
        tenant.stripeAccount?.chargesEnabled &&
        !tenant.stripeAccount.disconnectedAt,
      ),
      supportUntil: activeGrant(tenant.supportGrants[0])?.expiresAt ?? null,
      actions,
    };
  }

  /** A free plan: a pilot, or a trial until a date. */
  async setPlan(
    staffUserId: number,
    tenantId: number,
    { offerId = null, reason, status, trialEndsAt }: SetWorkspacePlanDto,
  ): Promise<void> {
    if (status === 'TRIALING') {
      const time = trialEndsAt?.getTime() ?? 0;

      if (time <= Date.now() || time > Date.now() + LONGEST_TRIAL_MS) {
        throw new BadRequestException(
          'The trial must end in the future, within a year',
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, tenantId);
      await tx.workspacePlan.createMany({
        data: { tenantId },
        skipDuplicates: true,
      });
      await tx.$queryRaw`
        SELECT "id" FROM "WorkspacePlan" WHERE "tenantId" = ${tenantId} FOR UPDATE`;
      const plan = await tx.workspacePlan.findUniqueOrThrow({
        where: { tenantId },
      });

      if (plan.stripeSubscriptionId) {
        throw new ConflictException(
          'This workspace pays with Stripe: change its subscription there',
        );
      }

      const offer = offerId
        ? await tx.offer.findUnique({ where: { id: offerId } })
        : null;

      if (offerId && !offer) {
        throw new NotFoundException(`Offer with id=${offerId} not found`);
      }

      await tx.workspacePlan.update({
        where: { tenantId },
        data: {
          status,
          offerId,
          trialEndsAt: status === 'TRIALING' ? trialEndsAt : null,
          trialNoticeAt: null,
          pastDueSince: null,
          endedAt: null,
          endsAt: null,
        },
      });
      const metadata = {
        fromStatus: plan.status,
        toStatus: status,
        offer: offer?.name ?? null,
        ...(status === 'TRIALING' && {
          trialEndsAt: trialEndsAt!.toISOString(),
        }),
      };
      await this.journal.record(tx, {
        staffUserId,
        tenantId,
        action: 'workspace.plan_set',
        reason,
        metadata,
      });
      await this.tell(tx, tenantId, AuditLogAction.WorkspacePlanChanged, {
        ...metadata,
        reason,
      });
    });
  }

  /** The owner signs in again. Nothing had been deleted. */
  async reopen(
    staffUserId: number,
    tenantId: number,
    reason: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, tenantId);
      const { count } = await tx.tenant.updateMany({
        where: { id: tenantId, closedAt: { not: null } },
        data: { closedAt: null },
      });

      if (count === 0) {
        throw new ConflictException('This workspace is not closed');
      }

      await this.journal.record(tx, {
        staffUserId,
        tenantId,
        action: 'workspace.reopened',
        reason,
      });
      await this.tell(tx, tenantId, AuditLogAction.WorkspaceReopened, {
        reason,
      });
    });
  }

  async syncPlan(staffUserId: number, tenantId: number): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, tenantId);
      await this.journal.record(tx, {
        staffUserId,
        tenantId,
        action: 'workspace.plan_synced',
      });
    });
    await this.billing.sync(tenantId);
  }

  private async lock(
    tx: Prisma.TransactionClient,
    tenantId: number,
  ): Promise<void> {
    await lockTenant(tx, tenantId);

    if ((await tx.tenant.count({ where: { id: tenantId } })) === 0) {
      throw notFound(tenantId);
    }
  }

  /** The company sees in its own journal what the staff changed. */
  private async tell(
    tx: Prisma.TransactionClient,
    tenantId: number,
    action: AuditLogAction,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId,
        action,
        entityType: AuditLogEntityType.Workspace,
        entityId: tenantId,
        metadata: { ...metadata, by: 'RevenueOps' },
      },
    });
  }
}

function statusFilter(
  status: WorkspacesQueryDto['status'],
): Prisma.TenantWhereInput {
  switch (status) {
    case undefined:
      return {};
    case 'CLOSED':
      return { closedAt: { not: null } };
    case 'PILOT':
      return { OR: [{ plan: null }, { plan: { status } }] };
    default:
      return { plan: { status } };
  }
}

function toSummary({ memberships, plan, settings, ...tenant }: Summary) {
  return {
    id: tenant.id,
    name: settings?.companyName ?? tenant.name,
    createdAt: tenant.createdAt,
    closedAt: tenant.closedAt,
    owner: memberships[0]?.user ?? null,
    plan: {
      ...getWorkspaceAccess(plan),
      status: plan?.status ?? ('PILOT' as const),
      offer: plan?.offer ?? null,
      trialEndsAt: plan?.trialEndsAt ?? null,
      endsAt: plan?.endsAt ?? null,
      hasSubscription: Boolean(plan?.stripeSubscriptionId),
      stripeCustomerId: plan?.stripeCustomerId ?? null,
    },
  };
}

function notFound(id: number): NotFoundException {
  return new NotFoundException(`Workspace with id=${id} not found`);
}
