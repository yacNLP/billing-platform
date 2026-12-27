import { Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Requires } from '../auth/requires.decorator';
import { LoadSampleDataResponse } from './dto/load-sample-data-response.type';
import { DemoService } from './demo.service';

@ApiTags('demo')
@ApiBearerAuth()
@Requires('workspace.manage')
@Controller('demo')
export class DemoController {
  constructor(private readonly demoService: DemoService) {}

  @Post('load-sample-data')
  loadSampleData(): Promise<LoadSampleDataResponse> {
    return this.demoService.loadSampleData();
  }
}
