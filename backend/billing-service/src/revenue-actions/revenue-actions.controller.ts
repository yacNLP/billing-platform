import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RevenueActionsQueryDto } from './dto/revenue-actions-query.dto';
import { RevenueActionsService } from './revenue-actions.service';

import { Requires } from '../auth/requires.decorator';

@ApiTags('revenue-actions')
@ApiBearerAuth()
@Requires('reports.read')
@Controller('revenue-actions')
export class RevenueActionsController {
  constructor(private readonly revenueActionsService: RevenueActionsService) {}
  @Get()
  findAll(@Query() query: RevenueActionsQueryDto) {
    return this.revenueActionsService.findAll(query);
  }
}
