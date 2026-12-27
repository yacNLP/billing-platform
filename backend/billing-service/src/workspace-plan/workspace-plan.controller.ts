import { Body, Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowedWhenReadOnly, OwnerOnly } from '../auth/access.decorators';
import { Role } from '../auth/role.enum';
import { Roles } from '../auth/roles.decorator';
import { GrantSupportDto } from './dto/grant-support.dto';
import { PlanCheckoutDto } from './dto/plan-checkout.dto';
import {
  SupportAccessResponse,
  SupportAccessService,
} from './support-access.service';
import {
  WorkspacePlanResponse,
  WorkspacePlanService,
} from './workspace-plan.service';

@ApiTags('workspace')
@ApiBearerAuth()
@AllowedWhenReadOnly()
@Controller('workspace')
export class WorkspacePlanController {
  constructor(
    private readonly plans: WorkspacePlanService,
    private readonly supportAccess: SupportAccessService,
  ) {}

  /** For every member: the end of the trial concerns them all. */
  @Get('plan')
  find(): Promise<WorkspacePlanResponse> {
    return this.plans.find();
  }

  @Roles(Role.ADMIN)
  @OwnerOnly()
  @HttpCode(200)
  @Post('plan/checkout')
  startCheckout(@Body() { offerId }: PlanCheckoutDto) {
    return this.plans.startCheckout(offerId);
  }

  @Roles(Role.ADMIN)
  @OwnerOnly()
  @HttpCode(200)
  @Post('plan/portal')
  openPortal() {
    return this.plans.openPortal();
  }

  @Roles(Role.ADMIN)
  @OwnerOnly()
  @HttpCode(200)
  @Post('plan/refresh')
  refresh(): Promise<WorkspacePlanResponse> {
    return this.plans.refresh();
  }

  @Roles(Role.ADMIN)
  @Get('support-access')
  findSupportAccess(): Promise<SupportAccessResponse> {
    return this.supportAccess.find();
  }

  @Roles(Role.ADMIN)
  @HttpCode(200)
  @Post('support-access')
  grantSupport(
    @Body() { hours }: GrantSupportDto,
  ): Promise<SupportAccessResponse> {
    return this.supportAccess.grant(hours);
  }

  @Roles(Role.ADMIN)
  @HttpCode(204)
  @Delete('support-access')
  revokeSupport(): Promise<void> {
    return this.supportAccess.revoke();
  }
}
