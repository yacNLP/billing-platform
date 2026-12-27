import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { hashPassword, isPasswordValid } from '../auth/password';
import { addedTo, describeRights, rightsOf } from '../auth/permissions';
import { SessionsService } from '../auth/sessions.service';
import { isEffectiveOwner } from '../auth/workspace-owner';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { ownershipEmail } from '../email/account-emails';
import { EmailOutboxService } from '../email/email-outbox.service';
import { toLocale } from '../email/email-template';
import { PrismaService } from '../prisma.service';
import { assertWithinLimits } from '../workspace-plan/workspace-limits';
import { CreateTeamMemberDto } from './dto/create-team-member.dto';
import { MemberRightsDto } from './dto/member-rights.dto';
import { TeamMemberResponse } from './dto/team-member-response.type';

const WITH_USER = {
  user: {
    select: {
      id: true,
      email: true,
      name: true,
      locale: true,
      tenantId: true,
      twoFactor: { select: { confirmedAt: true } },
    },
  },
} satisfies Prisma.MembershipInclude;

type Member = Prisma.MembershipGetPayload<{ include: typeof WITH_USER }>;

@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly outbox: EmailOutboxService,
    private readonly sessions: SessionsService,
  ) {}

  async findMembers(): Promise<TeamMemberResponse[]> {
    const tenantId = this.tenantContext.getTenantId();

    const members = await this.prisma.membership.findMany({
      where: { tenantId },
      include: WITH_USER,
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });

    return members.map(toResponse);
  }

  async createMember(dto: CreateTeamMemberDto): Promise<TeamMemberResponse> {
    const tenantId = this.tenantContext.getTenantId();
    const email = dto.email.trim().toLowerCase();
    const hashedPassword = await hashPassword(dto.password);

    try {
      const member = await this.prisma.$transaction(async (tx) => {
        await lockTenant(tx, tenantId);
        await assertWithinLimits(tx, tenantId, { members: 1 });
        const { id: userId } = await tx.user.create({
          data: { email, password: hashedPassword, tenantId },
        });
        const member = await tx.membership.create({
          data: { tenantId, userId, ...rightsOf(dto) },
          include: WITH_USER,
        });
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.TeamMemberCreated,
            entityType: AuditLogEntityType.TeamMember,
            entityId: userId,
            metadata: { email, ...describeRights(member) },
          },
        ]);

        return member;
      });

      return toResponse(member);
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email already registered');
      }

      throw error;
    }
  }

  async updateMemberRole(
    id: number,
    dto: MemberRightsDto,
  ): Promise<TeamMemberResponse> {
    const tenantId = this.tenantContext.getTenantId();

    // Locked: two admins demoting each other at the same time would otherwise
    // both pass the check and leave the tenant without any admin.
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const member = await this.findMemberOrThrow(tx, id, tenantId);

      if (member.role === Role.ADMIN && dto.role !== Role.ADMIN) {
        await this.ensureAnotherAdminExists(tx, id, tenantId);
        assertNotOwner(member);
      }

      const updated = await tx.membership.update({
        where: { id: member.id },
        data: rightsOf(dto),
        include: WITH_USER,
      });

      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.TeamMemberRoleUpdated,
          entityType: AuditLogEntityType.TeamMember,
          entityId: id,
          metadata: {
            email: updated.user.email,
            fromRole: member.role,
            toRole: updated.role,
            fromPermissions: addedTo(member),
            toPermissions: addedTo(updated),
          },
        },
      ]);

      return updated;
    });

    return toResponse(updated);
  }

  /** The next owner is an admin of the workspace, who knows it. */
  async transferOwnership(id: number, currentPassword: string): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    const actor = await this.prisma.user.findUniqueOrThrow({
      where: { id: this.tenantContext.getActorUserId() },
    });

    if (!(await isPasswordValid(currentPassword, actor.password))) {
      throw new BadRequestException('The current password is not correct');
    }

    const noticeId = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const next = await this.findMemberOrThrow(tx, id, tenantId);

      if (next.role !== Role.ADMIN) {
        throw new ConflictException('The owner must be an admin');
      }

      // Read again: another transfer may have just finished.
      if (!(await this.isOwner(tx, tenantId, actor.id))) {
        throw new ForbiddenException(
          'Only the owner of the workspace can do it',
        );
      }

      await tx.membership.updateMany({
        where: { tenantId, isOwner: true },
        data: { isOwner: false },
      });
      await tx.membership.update({
        where: { id: next.id },
        data: { isOwner: true },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.WorkspaceOwnerChanged,
          entityType: AuditLogEntityType.Workspace,
          entityId: tenantId,
          metadata: { fromEmail: actor.email, toEmail: next.user.email },
        },
      ]);

      return this.outbox.queue(tx, {
        tenantId,
        kind: 'security_notice',
        recipient: actor.email,
        ...ownershipEmail(toLocale(actor.locale), next.user.email),
      });
    });

    this.outbox.deliverSoon(noticeId);
  }

  private async isOwner(
    tx: Prisma.TransactionClient,
    tenantId: number,
    userId: number,
  ): Promise<boolean> {
    return isEffectiveOwner(
      tx,
      tenantId,
      await this.findMemberOrThrow(tx, userId, tenantId),
    );
  }

  async deleteMember(id: number): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    const actorUserId = this.tenantContext.getActorUserId();

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const member = await this.findMemberOrThrow(tx, id, tenantId);

      if (id === actorUserId) {
        throw new BadRequestException('You cannot delete yourself');
      }

      if (member.role === Role.ADMIN) {
        await this.ensureAnotherAdminExists(tx, id, tenantId);
      }

      assertNotOwner(member);

      await this.removeMembership(tx, member);
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.TeamMemberDeleted,
          entityType: AuditLogEntityType.TeamMember,
          entityId: id,
          metadata: { email: member.user.email, ...describeRights(member) },
        },
      ]);
    });
  }

  /**
   * The account goes with its last workspace. Until then it only leaves this one,
   * and what the person does elsewhere is not touched.
   */
  private async removeMembership(
    tx: Prisma.TransactionClient,
    { id, tenantId, user }: Member,
  ): Promise<void> {
    // An invitation accepted at the same time waits, or is seen below.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
    await tx.membership.delete({ where: { id } });
    const other = await tx.membership.findFirst({
      where: { userId: user.id },
      orderBy: { id: 'asc' },
    });

    if (!other) {
      await tx.auditLog.updateMany({
        where: { actorUserId: user.id },
        data: { deletedActorEmail: user.email },
      });
      await tx.user.delete({ where: { id: user.id } });
      return;
    }

    // Before the change below, which a session of an older version relies on.
    await this.sessions.revoke(
      {
        userId: user.id,
        OR: [{ tenantId }, { tenantId: null, user: { tenantId } }],
      },
      tx,
    );
    await tx.user.updateMany({
      where: { id: user.id, tenantId },
      data: { tenantId: other.tenantId },
    });
  }

  private async findMemberOrThrow(
    tx: Prisma.TransactionClient,
    id: number,
    tenantId: number,
  ): Promise<Member> {
    const member = await tx.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId: id } },
      include: WITH_USER,
    });

    if (!member) {
      throw new NotFoundException(`Team member with id=${id} not found`);
    }

    return member;
  }

  private async ensureAnotherAdminExists(
    tx: Prisma.TransactionClient,
    currentAdminId: number,
    tenantId: number,
  ): Promise<void> {
    const otherAdminCount = await tx.membership.count({
      where: {
        tenantId,
        role: Role.ADMIN,
        userId: { not: currentAdminId },
      },
    });

    if (otherAdminCount === 0) {
      throw new ForbiddenException('At least one admin is required');
    }
  }
}

function toResponse(member: Member): TeamMemberResponse {
  const { createdAt, isOwner, role, user } = member;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role,
    extraPermissions: addedTo(member),
    isOwner,
    hasTwoFactor: Boolean(user.twoFactor?.confirmedAt),
    createdAt,
  };
}

function assertNotOwner({ isOwner }: { isOwner: boolean }): void {
  if (isOwner) {
    throw new ConflictException(
      'This person owns the workspace: transfer the ownership first',
    );
  }
}
