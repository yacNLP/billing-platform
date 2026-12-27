import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Requires } from '../auth/requires.decorator';
import { DiscountDto } from '../subscriptions/dto/subscription-price.dto';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import {
  ConfirmChangeDto,
  PreviewChangeDto,
} from './dto/change-subscription.dto';
import { SubscriptionChangesService } from './subscription-changes.service';
import { SubscriptionDiscountsService } from './subscription-discounts.service';

@ApiTags('subscriptions')
@ApiBearerAuth()
@Controller('subscriptions/:id')
export class SubscriptionChangesController {
  constructor(
    private readonly changes: SubscriptionChangesService,
    private readonly discounts: SubscriptionDiscountsService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  @Get('changes')
  findAll(@Param('id', ParseIntPipe) id: number) {
    return this.changes.findAll(id);
  }

  @Requires('subscriptions.manage')
  @Get('changes/preview')
  preview(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: PreviewChangeDto,
  ) {
    return this.changes.preview(id, query);
  }

  @Requires('subscriptions.manage')
  @Post('changes')
  @HttpCode(200)
  async change(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ConfirmChangeDto,
  ) {
    await this.changes.change(id, dto);
    return this.subscriptions.findOne(id);
  }

  /** Forgets the change that waits for the next period. */
  @Requires('subscriptions.manage')
  @Delete('changes/waiting')
  async cancelWaiting(@Param('id', ParseIntPipe) id: number) {
    await this.changes.cancelWaiting(id);
    return this.subscriptions.findOne(id);
  }

  @Requires('subscriptions.manage')
  @Put('discount')
  async setDiscount(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DiscountDto,
  ) {
    await this.discounts.set(id, dto);
    return this.subscriptions.findOne(id);
  }

  @Requires('subscriptions.manage')
  @Delete('discount')
  async endDiscount(@Param('id', ParseIntPipe) id: number) {
    await this.discounts.end(id);
    return this.subscriptions.findOne(id);
  }
}
