import { Body, Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowedWhenReadOnly, OwnerOnly } from '../auth/access.decorators';
import { Requires } from '../auth/requires.decorator';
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

  @Requires('workspace.manage')
  @OwnerOnly()
  @HttpCode(200)
  @Post('plan/checkout')
  startCheckout(@Body() { offerId }: PlanCheckoutDto) {
    return this.plans.startCheckout(offerId);
  }

  @Requires('workspace.manage')
  @OwnerOnly()
  @HttpCode(200)
  @Post('plan/portal')
  openPortal() {
    return this.plans.openPortal();
  }

  @Requires('workspace.manage')
  @OwnerOnly()
  @HttpCode(200)
  @Post('plan/refresh')
  refresh(): Promise<WorkspacePlanResponse> {
    return this.plans.refresh();
  }

  @Requires('workspace.manage')
  @Get('support-access')
  findSupportAccess(): Promise<SupportAccessResponse> {
    return this.supportAccess.find();
  }

  @Requires('workspace.manage')
  @HttpCode(200)
  @Post('support-access')
  grantSupport(
    @Body() { hours }: GrantSupportDto,
  ): Promise<SupportAccessResponse> {
    return this.supportAccess.grant(hours);
  }

  @Requires('workspace.manage')
  @HttpCode(204)
  @Delete('support-access')
  revokeSupport(): Promise<void> {
    return this.supportAccess.revoke();
  }
}
