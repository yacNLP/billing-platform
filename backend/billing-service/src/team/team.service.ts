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
import { hashPassword } from '../auth/password';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { CreateTeamMemberDto } from './dto/create-team-member.dto';
import { TeamMemberResponse } from './dto/team-member-response.type';
import { UpdateTeamMemberRoleDto } from './dto/update-team-member-role.dto';

@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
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

  async deleteMember(id: number): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    const actorUserId = this.tenantContext.getActorUserId();

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const member = await this.findMemberOrThrow(tx, id, tenantId);

      if (member.id === actorUserId) {
        throw new BadRequestException('You cannot delete yourself');
      }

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
    createdAt: Date;
  }): TeamMemberResponse {
    return {
      id: member.id,
      name: member.name,
      email: member.email,
      role: member.role,
      createdAt: member.createdAt,
    };
  }
}
