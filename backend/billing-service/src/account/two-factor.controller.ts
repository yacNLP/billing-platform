import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AllowedWhenReadOnly,
  AllowedWithoutTwoFactor,
} from '../auth/access.decorators';
import { AuthThrottle } from '../auth/auth-throttle.decorator';
import { CodeDto } from '../auth/dto/second-factor.dto';
import {
  RecoveryCodes,
  TwoFactorService,
  TwoFactorSetup,
} from '../auth/two-factor.service';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { EmailVerificationService } from '../auth/email-verification.service';
import { AccountService } from './account.service';
import { CurrentPasswordDto, PasswordAndCodeDto } from './dto/two-factor.dto';

/**
 * The second step of the sign in of the user. Each change asks for the password
 * again: a browser left open is not enough.
 */
@ApiTags('account')
@ApiBearerAuth()
@AllowedWhenReadOnly()
@AllowedWithoutTwoFactor()
@AuthThrottle('LOGIN')
@Controller('account/two-factor')
export class TwoFactorController {
  constructor(
    private readonly account: AccountService,
    private readonly twoFactor: TwoFactorService,
    private readonly emailVerification: EmailVerificationService,
    private readonly tenantContext: TenantContext,
    private readonly prisma: PrismaService,
  ) {}

  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post('setup')
  async start(
    @Body() { currentPassword }: CurrentPasswordDto,
  ): Promise<TwoFactorSetup> {
    // Otherwise somebody could lock the real owner of the address out.
    await this.emailVerification.assertVerified(
      this.tenantContext.getActorUserId(),
    );

    return this.twoFactor.start(
      await this.account.getUserWithPassword(currentPassword),
    );
  }

  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post('confirm')
  async confirm(@Body() { code }: CodeDto): Promise<RecoveryCodes> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: this.tenantContext.getActorUserId() },
    });

    return this.twoFactor.confirm(
      user,
      code,
      this.tenantContext.getSessionId(),
    );
  }

  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post('recovery-codes')
  async renewRecoveryCodes(
    @Body() { code, currentPassword }: PasswordAndCodeDto,
  ): Promise<RecoveryCodes> {
    return this.twoFactor.renewRecoveryCodes(
      await this.account.getUserWithPassword(currentPassword),
      code,
    );
  }

  @HttpCode(204)
  @Post('disable')
  async disable(
    @Body() { code, currentPassword }: PasswordAndCodeDto,
  ): Promise<void> {
    await this.twoFactor.disable(
      await this.account.getUserWithPassword(currentPassword),
      code,
    );
  }
}
