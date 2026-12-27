import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Requires } from '../auth/requires.decorator';
import {
  EmailWordingDto,
  EmailWordingParamsDto,
} from './dto/email-wording.dto';
import { EmailWordingsService } from './email-wordings.service';

@ApiTags('email-wordings')
@ApiBearerAuth()
@Controller('email-wordings')
export class EmailWordingsController {
  constructor(private readonly wordings: EmailWordingsService) {}

  @Requires('settings.manage')
  @Get()
  findAll() {
    return this.wordings.findAll();
  }

  @Requires('settings.manage')
  @HttpCode(204)
  @Put(':kind/:locale')
  save(
    @Param() { kind, locale }: EmailWordingParamsDto,
    @Body() body: EmailWordingDto,
  ): Promise<void> {
    return this.wordings.save(kind, locale, body);
  }

  @Requires('settings.manage')
  @HttpCode(204)
  @Delete(':kind/:locale')
  reset(@Param() { kind, locale }: EmailWordingParamsDto): Promise<void> {
    return this.wordings.reset(kind, locale);
  }

  /** Sends nothing. */
  @Requires('settings.manage')
  @HttpCode(200)
  @Post(':kind/:locale/preview')
  preview(
    @Param() { kind, locale }: EmailWordingParamsDto,
    @Body() body: EmailWordingDto,
  ) {
    return this.wordings.preview(kind, locale, body);
  }
}
