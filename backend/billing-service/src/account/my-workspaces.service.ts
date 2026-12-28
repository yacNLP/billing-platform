import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, Role } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { acceptTerms } from '../terms/terms';
import { createWorkspace, ownerOf } from '../auth/create-workspace';
import { EmailVerificationService } from '../auth/email-verification.service';
import { InvitationAcceptanceService } from '../auth/invitation-acceptance.service';
import { enterWorkspace } from '../auth/session-workspace';
import { SessionsService } from '../auth/sessions.service';
import type { LoginResponse } from '../auth/types/auth-response.type';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';

export type MyWorkspace = {
  id: number;
  name: string;
  role: Role;
  isOwner: boolean;
  isCurrent: boolean;
};

/**
 * The companies of one account. The session is in one of them at a time, which
 * the server remembers: the token of another one is refused from then on.
 */
@Injectable()
export class MyWorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly sessions: SessionsService,
    private readonly invitations: InvitationAcceptanceService,
    private readonly emailVerification: EmailVerificationService,
  ) {}

  async findAll(): Promise<MyWorkspace[]> {
    const memberships = await this.prisma.membership.findMany({
      where: {
        userId: this.tenantContext.getActorUserId(),
        tenant: { closedAt: null },
      },
      select: {
        role: true,
        isOwner: true,
        tenant: {
          select: {
            id: true,
            name: true,
            settings: { select: { companyName: true } },
          },
        },
      },
    });

    return memberships
      .map(({ isOwner, role, tenant }) => ({
        id: tenant.id,
        name: tenant.settings?.companyName ?? tenant.name,
        role,
        isOwner,
        isCurrent: tenant.id === this.tenantContext.getTenantId(),
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  }

  async open(tenantId: number): Promise<LoginResponse> {
    const userId = this.tenantContext.getActorUserId();
    const membership = await this.prisma.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
      select: { tenant: { select: { closedAt: true } } },
    });

    if (!membership) {
      throw new NotFoundException(`Workspace with id=${tenantId} not found`);
    }

    if (membership.tenant.closedAt) {
      throw new ForbiddenException('This workspace is closed');
    }

    await this.prisma.$transaction(async (tx) => {
      await this.enter(tx, tenantId);
      await this.audit(tx, tenantId, AuditLogAction.WorkspaceEntered);
    });

    return this.issueToken();
  }

  /** Another company of the same person, who owns it. */
  async create(dto: CreateWorkspaceDto): Promise<LoginResponse> {
    const userId = this.tenantContext.getActorUserId();
    await this.emailVerification.assertVerified(userId);

    await this.prisma.$transaction(async (tx) => {
      const { email } = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { email: true },
      });
      const tenantId = await createWorkspace(tx, {
        ...dto,
        billingEmail: email,
      });
      await tx.membership.create({ data: { userId, ...ownerOf(tenantId) } });
      await this.enter(tx, tenantId);
      await this.audit(tx, tenantId, AuditLogAction.WorkspaceCreated);
      await acceptTerms(tx, { tenantId, userId, version: dto.acceptedTerms });
    });

    return this.issueToken();
  }

  async join(token: string): Promise<LoginResponse> {
    await this.invitations.join(
      this.tenantContext.getActorUserId(),
      this.tenantContext.getSessionId(),
      token,
    );

    return this.issueToken();
  }

  private enter(tx: Prisma.TransactionClient, tenantId: number) {
    return enterWorkspace(tx, {
      sessionId: this.tenantContext.getSessionId(),
      tenantId,
      userId: this.tenantContext.getActorUserId(),
    });
  }

  private async issueToken(): Promise<LoginResponse> {
    return {
      accessToken: await this.sessions.issueAccessToken(
        this.tenantContext.getSessionId(),
      ),
    };
  }

  /** In the workspace that is entered, not in the one that the request is in. */
  private async audit(
    tx: Prisma.TransactionClient,
    tenantId: number,
    action: AuditLogAction,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId,
        actorUserId: this.tenantContext.getActorUserId(),
        action,
        entityType: AuditLogEntityType.Workspace,
        entityId: tenantId,
      },
    });
  }
}
