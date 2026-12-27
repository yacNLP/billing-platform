import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowedInSupport, StaffOnly } from '../auth/access.decorators';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request.type';
import type { LoginResponse } from '../auth/types/auth-response.type';
import { PrismaService } from '../prisma.service';
import { SaveOfferDto } from '../workspace-plan/dto/save-offer.dto';
import { OffersService } from '../workspace-plan/offers.service';
import {
  PlatformPageDto,
  ReasonDto,
  SetWorkspacePlanDto,
  WorkspacesQueryDto,
} from './dto/platform.dto';
import { PlatformJournal } from './platform-journal.service';
import { PlatformWorkspacesService } from './platform-workspaces.service';
import { SupportSessionsService } from './support-sessions.service';

/** The internal administration of RevenueOps. */
@ApiTags('platform')
@ApiBearerAuth()
@StaffOnly()
@Controller('platform')
export class PlatformController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaces: PlatformWorkspacesService,
    private readonly offers: OffersService,
    private readonly journal: PlatformJournal,
    private readonly support: SupportSessionsService,
  ) {}

  @Get('overview')
  getOverview() {
    return this.workspaces.getOverview();
  }

  @Get('workspaces')
  findWorkspaces(@Query() query: WorkspacesQueryDto) {
    return this.workspaces.findAll(query);
  }

  @Get('workspaces/:id')
  findWorkspace(@Param('id', ParseIntPipe) id: number) {
    return this.workspaces.findOne(id);
  }

  @HttpCode(204)
  @Put('workspaces/:id/plan')
  setPlan(
    @Req() { user }: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetWorkspacePlanDto,
  ): Promise<void> {
    return this.workspaces.setPlan(user.id, id, dto);
  }

  /** Reads the subscription at Stripe again, when an event was lost. */
  @HttpCode(204)
  @Post('workspaces/:id/plan/sync')
  syncPlan(
    @Req() { user }: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    return this.workspaces.syncPlan(user.id, id);
  }

  @HttpCode(204)
  @Post('workspaces/:id/reopen')
  reopen(
    @Req() { user }: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() { reason }: ReasonDto,
  ): Promise<void> {
    return this.workspaces.reopen(user.id, id, reason);
  }

  @HttpCode(200)
  @Post('workspaces/:id/support-session')
  enter(
    @Req() { user }: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() { reason }: ReasonDto,
  ): Promise<LoginResponse> {
    return this.support.enter(user, id, reason);
  }

  @AllowedInSupport()
  @HttpCode(200)
  @Post('support-session/leave')
  leave(@Req() { user }: AuthenticatedRequest): Promise<LoginResponse> {
    return this.support.leave(user);
  }

  @Get('offers')
  findOffers() {
    return this.offers.findAll();
  }

  @Post('offers')
  createOffer(@Req() request: AuthenticatedRequest, @Body() dto: SaveOfferDto) {
    return this.prisma.$transaction(async (tx) => {
      const offer = await this.offers.create(tx, dto);
      await this.journal.record(tx, {
        staffUserId: request.user.id,
        action: 'offer.created',
        metadata: { code: offer.code, amount: offer.amount },
      });

      return offer;
    });
  }

  @Put('offers/:id')
  updateOffer(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SaveOfferDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const offer = await this.offers.update(tx, id, dto);
      await this.journal.record(tx, {
        staffUserId: request.user.id,
        action: 'offer.updated',
        metadata: {
          code: offer.code,
          amount: offer.amount,
          isPublic: offer.isPublic,
          maxCustomers: offer.maxCustomers,
          maxMembers: offer.maxMembers,
        },
      });

      return offer;
    });
  }

  @Get('actions')
  findActions(@Query() query: PlatformPageDto) {
    return this.journal.findAll(query);
  }
}
