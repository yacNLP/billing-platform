import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from 'src/auth/role.enum';
import { Roles } from 'src/auth/roles.decorator';
import { CancelSubscriptionDto } from './dto/cancel-subscription.dto';
import { CreateSubscriptionDto } from './dto/create-subscription.dto';
import { ReplacementQueryDto } from './dto/replacement-query.dto';
import {
  ConfirmServiceChangeDto,
  ServiceChangeQueryDto,
} from './dto/service-change.dto';
import { SubscriptionsQueryDto } from './dto/subscriptions-query.dto';
import { SubscriptionReplacementService } from './subscription-replacement.service';
import { SubscriptionSuspensionService } from './subscription-suspension.service';
import { SubscriptionsService } from './subscriptions.service';

@ApiTags('subscriptions')
@ApiBearerAuth()
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(
    private readonly subscriptionsService: SubscriptionsService,
    private readonly replacementService: SubscriptionReplacementService,
    private readonly suspensionService: SubscriptionSuspensionService,
  ) {}

  @Roles(Role.ADMIN)
  @Post()
  create(@Body() dto: CreateSubscriptionDto) {
    return this.subscriptionsService.create(dto);
  }

  @Get()
  findAll(@Query() query: SubscriptionsQueryDto) {
    return this.subscriptionsService.findAll(query);
  }

  @Roles(Role.ADMIN)
  @Get('replacement-preview')
  previewReplacement(@Query() query: ReplacementQueryDto) {
    return this.replacementService.preview(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.subscriptionsService.findOne(id);
  }

  @Get(':id/history')
  getHistory(@Param('id', ParseIntPipe) id: number) {
    return this.suspensionService.getHistory(id);
  }

  @Roles(Role.ADMIN)
  @Get(':id/suspension-preview')
  previewSuspension(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: ServiceChangeQueryDto,
  ) {
    return this.suspensionService.previewSuspension(id, query.effectiveAt);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/suspend')
  suspend(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ConfirmServiceChangeDto,
  ) {
    return this.suspensionService.suspend(id, dto);
  }

  @Roles(Role.ADMIN)
  @Get(':id/resumption-preview')
  previewResumption(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: ServiceChangeQueryDto,
  ) {
    return this.suspensionService.previewResumption(id, query.effectiveAt);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/resume')
  resume(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ConfirmServiceChangeDto,
  ) {
    return this.suspensionService.resume(id, dto);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/cancel')
  cancel(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CancelSubscriptionDto,
  ) {
    return this.subscriptionsService.cancel(id, dto);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/undo-cancellation')
  undoCancellation(@Param('id', ParseIntPipe) id: number) {
    return this.subscriptionsService.undoCancellation(id);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/keep')
  keep(@Param('id', ParseIntPipe) id: number) {
    return this.subscriptionsService.keep(id);
  }
}
