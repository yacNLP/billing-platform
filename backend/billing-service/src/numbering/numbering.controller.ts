import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Requires } from '../auth/requires.decorator';
import { PreviewNumberingDto, UpdateNumberingDto } from './dto/numbering.dto';
import {
  Numbering,
  NumberingPreview,
  NumberingService,
} from './numbering.service';

@ApiTags('numbering')
@ApiBearerAuth()
@Controller('numbering')
export class NumberingController {
  constructor(private readonly numbering: NumberingService) {}

  @Get()
  find(): Promise<Numbering> {
    return this.numbering.find();
  }

  @Requires('settings.manage')
  @Post('preview')
  @HttpCode(200)
  preview(@Body() body: PreviewNumberingDto): Promise<NumberingPreview> {
    return this.numbering.preview(body);
  }

  @Requires('settings.manage')
  @Put()
  update(@Body() body: UpdateNumberingDto): Promise<Numbering> {
    return this.numbering.update(body);
  }
}
