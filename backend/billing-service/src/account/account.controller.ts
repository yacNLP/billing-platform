import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthThrottle } from '../auth/auth-throttle.decorator';
import {
  AllowedWhenReadOnly,
  AllowedWithoutTwoFactor,
} from '../auth/access.decorators';
import type { LoginResponse } from '../auth/types/auth-response.type';
import {
  AccountResponse,
  AccountService,
  SessionResponse,
} from './account.service';
import { ChangeEmailDto } from './dto/change-email.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateAccountDto } from './dto/update-account.dto';

@ApiTags('account')
@ApiBearerAuth()
@AllowedWhenReadOnly()
@AllowedWithoutTwoFactor()
@Controller('account')
export class AccountController {
  constructor(private readonly accountService: AccountService) {}

  @Get()
  getAccount(): Promise<AccountResponse> {
    return this.accountService.getAccount();
  }

  /** Also for a member who is not an admin: it is about themselves. */
  @Header('Cache-Control', 'no-store')
  @Get('personal-data')
  exportPersonalData() {
    return this.accountService.exportPersonalData();
  }

  @Patch()
  update(@Body() dto: UpdateAccountDto): Promise<AccountResponse> {
    return this.accountService.update(dto);
  }

  // The same limit as a sign in: these two check a password.
  @AuthThrottle('LOGIN')
  @HttpCode(200)
  @Post('password')
  changePassword(@Body() dto: ChangePasswordDto): Promise<LoginResponse> {
    return this.accountService.changePassword(dto);
  }

  @AuthThrottle('LOGIN')
  @HttpCode(200)
  @Post('email')
  changeEmail(@Body() dto: ChangeEmailDto): Promise<AccountResponse> {
    return this.accountService.changeEmail(dto);
  }

  @HttpCode(204)
  @Post('email/verification')
  resendVerification(): Promise<void> {
    return this.accountService.resendVerification();
  }

  @Get('sessions')
  findSessions(): Promise<SessionResponse[]> {
    return this.accountService.findSessions();
  }

  @HttpCode(204)
  @Delete('sessions/others')
  revokeOtherSessions(): Promise<void> {
    return this.accountService.revokeOtherSessions();
  }

  @HttpCode(204)
  @Delete('sessions/:id')
  revokeSession(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.accountService.revokeSession(id);
  }
}
