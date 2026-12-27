import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { AllowedWhenReadOnly } from '../auth/access.decorators';
import { Requires } from '../auth/requires.decorator';
import { TwoFactorService } from '../auth/two-factor.service';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';

class WorkspaceSecurityDto {
  @IsBoolean()
  requiresTwoFactor!: boolean;
}

type WorkspaceSecurity = {
  requiresTwoFactor: boolean;
  /** Those that would have to turn it on at their next visit. */
  membersWithoutTwoFactor: number;
};

@ApiTags('workspace')
@ApiBearerAuth()
@Requires('workspace.manage')
@AllowedWhenReadOnly()
@Controller('workspace/security')
export class WorkspaceSecurityController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly twoFactor: TwoFactorService,
  ) {}

  @Get()
  async find(): Promise<WorkspaceSecurity> {
    const tenantId = this.tenantContext.getTenantId();
    const [{ requiresTwoFactor }, membersWithoutTwoFactor] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { requiresTwoFactor: true },
      }),
      this.prisma.membership.count({
        where: {
          tenantId,
          user: {
            OR: [{ twoFactor: null }, { twoFactor: { confirmedAt: null } }],
          },
        },
      }),
    ]);

    return { requiresTwoFactor, membersWithoutTwoFactor };
  }

  @HttpCode(200)
  @Put()
  async update(
    @Body() { requiresTwoFactor }: WorkspaceSecurityDto,
  ): Promise<WorkspaceSecurity> {
    const tenantId = this.tenantContext.getTenantId();

    if (
      requiresTwoFactor &&
      !(await this.twoFactor.isEnabled(this.tenantContext.getActorUserId()))
    ) {
      throw new ConflictException(
        'Turn on two-factor authentication for your own account first',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.tenant.updateMany({
        where: { id: tenantId, requiresTwoFactor: !requiresTwoFactor },
        data: { requiresTwoFactor },
      });

      if (count > 0) {
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.WorkspaceSecurityUpdated,
            entityType: AuditLogEntityType.Workspace,
            entityId: tenantId,
            metadata: { requiresTwoFactor },
          },
        ]);
      }
    });

    return this.find();
  }
}
