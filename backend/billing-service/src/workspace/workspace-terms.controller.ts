import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowedWhenReadOnly } from '../auth/access.decorators';
import { Requires } from '../auth/requires.decorator';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { acceptTerms, TERMS_VERSION } from '../terms/terms';
import { AcceptTermsDto } from './dto/accept-terms.dto';

export type WorkspaceTerms = {
  version: string;
  /** Null until somebody of the company accepts this version. */
  accepted: { acceptedAt: Date; acceptedBy: string } | null;
};

/** The terms of service of RevenueOps, accepted by a company. */
@ApiTags('workspace')
@ApiBearerAuth()
@Requires('workspace.manage')
@AllowedWhenReadOnly()
@Controller('workspace/terms')
export class WorkspaceTermsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
  ) {}

  @Get()
  async find(): Promise<WorkspaceTerms> {
    const acceptance = await this.prisma.termsAcceptance.findUnique({
      where: {
        tenantId_version: {
          tenantId: this.tenantContext.getTenantId(),
          version: TERMS_VERSION,
        },
      },
      select: { acceptedAt: true, acceptedBy: true },
    });

    return {
      version: TERMS_VERSION,
      accepted: acceptance,
    };
  }

  @Post()
  async accept(@Body() { version }: AcceptTermsDto): Promise<WorkspaceTerms> {
    await this.prisma.$transaction((tx) =>
      acceptTerms(tx, {
        tenantId: this.tenantContext.getTenantId(),
        userId: this.tenantContext.getActorUserId(),
        version,
      }),
    );

    return this.find();
  }
}
