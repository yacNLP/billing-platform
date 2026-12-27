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
import { isEffectiveOwner } from '../auth/workspace-owner';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { ownershipEmail } from '../email/account-emails';
import { EmailOutboxService } from '../email/email-outbox.service';
import { toLocale } from '../email/email-template';
import { PrismaService } from '../prisma.service';
import { assertWithinLimits } from '../workspace-plan/workspace-limits';
import { CreateTeamMemberDto } from './dto/create-team-member.dto';
import { TeamMemberResponse } from './dto/team-member-response.type';
import { UpdateTeamMemberRoleDto } from './dto/update-team-member-role.dto';

@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly outbox: EmailOutboxService,
  ) {}

  async findMembers(): Promise<TeamMemberResponse[]> {
    const tenantId = this.tenantContext.getTenantId();

    const members = await this.prisma.user.findMany({
      where: { tenantId },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    });

    return members.map((member) => this.toResponse(member));
  }

  async createMember(dto: CreateTeamMemberDto): Promise<TeamMemberResponse> {
    const tenantId = this.tenantContext.getTenantId();
    const email = dto.email.trim().toLowerCase();
    const hashedPassword = await hashPassword(dto.password);

    try {
      const member = await this.prisma.$transaction(async (tx) => {
        await lockTenant(tx, tenantId);
        await assertWithinLimits(tx, tenantId, { members: 1 });
        const member = await tx.user.create({
          data: {
            email,
            password: hashedPassword,
            role: dto.role,
            tenantId,
          },
        });
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.TeamMemberCreated,
            entityType: AuditLogEntityType.TeamMember,
            entityId: member.id,
            metadata: {
              email: member.email,
              role: member.role,
            },
          },
        ]);

        return member;
      });

      return this.toResponse(member);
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
    dto: UpdateTeamMemberRoleDto,
  ): Promise<TeamMemberResponse> {
    const tenantId = this.tenantContext.getTenantId();

    // Locked: two admins demoting each other at the same time would otherwise
    // both pass the check and leave the tenant without any admin.
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const member = await this.findMemberOrThrow(tx, id, tenantId);

      if (member.role === Role.ADMIN && dto.role !== Role.ADMIN) {
        assertNotOwner(member);
        await this.ensureAnotherAdminExists(tx, member.id, tenantId);
      }

      const updated = await tx.user.update({
        where: { id: member.id, tenantId },
        data: { role: dto.role },
      });

      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.TeamMemberRoleUpdated,
          entityType: AuditLogEntityType.TeamMember,
          entityId: updated.id,
          metadata: {
            email: updated.email,
            fromRole: member.role,
            toRole: updated.role,
          },
        },
      ]);

      return updated;
    });

    return this.toResponse(updated);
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

      await tx.user.updateMany({
        where: { tenantId, isOwner: true },
        data: { isOwner: false },
      });
      await tx.user.update({
        where: { id: next.id, tenantId },
        data: { isOwner: true },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.WorkspaceOwnerChanged,
          entityType: AuditLogEntityType.Workspace,
          entityId: tenantId,
          metadata: { fromEmail: actor.email, toEmail: next.email },
        },
      ]);

      return this.outbox.queue(tx, {
        tenantId,
        kind: 'security_notice',
        recipient: actor.email,
        ...ownershipEmail(toLocale(actor.locale), next.email),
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
      await tx.user.findUniqueOrThrow({ where: { id: userId } }),
    );
  }

  async deleteMember(id: number): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    const actorUserId = this.tenantContext.getActorUserId();

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const member = await this.findMemberOrThrow(tx, id, tenantId);

      if (member.id === actorUserId) {
        throw new BadRequestException('You cannot delete yourself');
      }

      assertNotOwner(member);

      if (member.role === Role.ADMIN) {
        await this.ensureAnotherAdminExists(tx, member.id, tenantId);
      }

      await tx.user.delete({ where: { id: member.id, tenantId } });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.TeamMemberDeleted,
          entityType: AuditLogEntityType.TeamMember,
          entityId: member.id,
          metadata: {
            email: member.email,
            role: member.role,
          },
        },
      ]);
    });
  }

  private async findMemberOrThrow(
    tx: Prisma.TransactionClient,
    id: number,
    tenantId: number,
  ) {
    const member = await tx.user.findFirst({
      where: { id, tenantId },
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
    const otherAdminCount = await tx.user.count({
      where: {
        tenantId,
        role: Role.ADMIN,
        id: { not: currentAdminId },
      },
    });

    if (otherAdminCount === 0) {
      throw new ForbiddenException('At least one admin is required');
    }
  }

  private toResponse(member: {
    id: number;
    name: string | null;
    email: string;
    role: Role;
    isOwner: boolean;
    createdAt: Date;
  }): TeamMemberResponse {
    return {
      id: member.id,
      name: member.name,
      email: member.email,
      role: member.role,
      isOwner: member.isOwner,
      createdAt: member.createdAt,
    };
  }
}

function assertNotOwner({ isOwner }: { isOwner: boolean }): void {
  if (isOwner) {
    throw new ConflictException(
      'This person owns the workspace: transfer the ownership first',
    );
  }
}
