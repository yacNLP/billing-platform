import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AgingReportService } from './aging-report.service';
import { AnalyticsService } from './analytics.service';
import {
  AgingQueryDto,
  CurrencyQueryDto,
  PeriodQueryDto,
} from './dto/reports.dto';
import { MrrReportService } from './mrr-report.service';
import { RevenueReportService } from './revenue-report.service';

import { Requires } from '../auth/requires.decorator';

@ApiTags('analytics')
@ApiBearerAuth()
@Requires('reports.read')
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly mrrReport: MrrReportService,
    private readonly revenueReport: RevenueReportService,
    private readonly agingReport: AgingReportService,
  ) {}

  @Get('summary')
  getSummary(@Query() { currency }: CurrencyQueryDto) {
    return this.analyticsService.getSummary(currency);
  }

  @Get('mrr')
  getMrr(@Query() query: PeriodQueryDto) {
    return this.mrrReport.getReport(query);
  }

  @Get('revenue')
  getRevenue(@Query() query: PeriodQueryDto) {
    return this.revenueReport.getReport(query);
  }

  @Get('aging')
  getAging(@Query() query: AgingQueryDto) {
    return this.agingReport.getReport(query);
  }
}
