import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AccountThrottlerGuard } from '../auth/account-throttler.guard';
import { AuthThrottle } from '../auth/auth-throttle.decorator';
import { Public } from '../auth/public.decorator';
import { TrustedOriginGuard } from '../auth/trusted-origin.guard';
import { OpenPortalDto, RequestLinkDto } from './dto/portal.dto';
import { forbidStorage, portalCookie } from './portal-cookie';
import { PortalSessionsService } from './portal-sessions.service';

/** Before the customer is known: see PortalController for what comes next. */
@ApiTags('portal')
@Public()
@Controller('portal')
export class PortalAccessController {
  constructor(private readonly sessions: PortalSessionsService) {}

  @AuthThrottle('PORTAL')
  @Get('companies/:key')
  describe(@Param('key') key: string): Promise<{ companyName: string }> {
    return this.sessions.describe(key);
  }

  @AuthThrottle('PASSWORD_RESET')
  @UseGuards(AccountThrottlerGuard)
  @HttpCode(204)
  @Post('links')
  requestLink(@Body() { company, email }: RequestLinkDto): Promise<void> {
    return this.sessions.requestLink(company, email);
  }

  @AuthThrottle('LINK')
  @UseGuards(TrustedOriginGuard)
  @HttpCode(204)
  @Post('session')
  async open(
    @Body() { token }: OpenPortalDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const opened = await this.sessions.open(token, req.header('user-agent'));
    await this.closePrevious(req);
    portalCookie.set(res, opened.token, opened.expiresAt);
    forbidStorage(res);
  }

  @AuthThrottle('PORTAL')
  @UseGuards(TrustedOriginGuard)
  @HttpCode(204)
  @Delete('session')
  async close(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.closePrevious(req);
    portalCookie.clear(res);
  }

  /** Its cookie is lost: the session must not stay open. */
  private async closePrevious(req: Request): Promise<void> {
    const previous = portalCookie.read(req);

    if (previous) {
      await this.sessions.close(previous);
    }
  }
}
