import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AccountThrottlerGuard } from './account-throttler.guard';
import { AuthThrottle } from './auth-throttle.decorator';
import { AuthService } from './auth.service';
import { AcceptInvitationDto } from './dto/accept-invitation.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SecondFactorDto } from './dto/second-factor.dto';
import { SignupDto } from './dto/signup.dto';
import { TokenDto } from './dto/token.dto';
import { EmailVerificationService } from './email-verification.service';
import {
  InvitationAcceptanceService,
  InvitationPreview,
} from './invitation-acceptance.service';
import { Public } from './public.decorator';
import {
  clearSessionCookie,
  readSessionCookie,
  setSessionCookie,
} from './session-cookie';
import { IssuedSession, SessionsService } from './sessions.service';
import { TrustedOriginGuard } from './trusted-origin.guard';
import type {
  LoginResponse,
  SecondFactorResponse,
} from './types/auth-response.type';

type OkResponse = { ok: true };

@ApiTags('auth')
@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessions: SessionsService,
    private readonly emailVerification: EmailVerificationService,
    private readonly invitations: InvitationAcceptanceService,
  ) {}

  @AuthThrottle('LOGIN')
  @UseGuards(AccountThrottlerGuard)
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse | SecondFactorResponse> {
    const session = await this.authService.login(
      dto.email,
      dto.password,
      req.header('user-agent'),
    );

    if ('secondFactorToken' in session) {
      res.setHeader('Cache-Control', 'no-store');

      return session;
    }

    return this.replaceSession(req, res, session);
  }

  @AuthThrottle('LOGIN')
  @Post('login/second-factor')
  async loginWithCode(
    @Body() dto: SecondFactorDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const session = await this.authService.loginWithCode(
      dto,
      req.header('user-agent'),
    );

    return this.replaceSession(req, res, session);
  }

  @AuthThrottle('SIGNUP')
  @Post('signup')
  async signup(
    @Body() dto: SignupDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const session = await this.authService.signup(
      dto,
      req.header('user-agent'),
    );

    return this.replaceSession(req, res, session);
  }

  /** Exchanges the cookie for a new access token, and renews the cookie. */
  @AuthThrottle('REFRESH')
  @UseGuards(TrustedOriginGuard)
  @HttpCode(200)
  @Post('refresh')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const token = readSessionCookie(req);

    if (!token) {
      throw new UnauthorizedException('Invalid session');
    }

    return respond(res, await this.sessions.refresh(token));
  }

  /** Works without an access token, which may have expired. */
  @UseGuards(TrustedOriginGuard)
  @HttpCode(204)
  @Post('logout')
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const token = readSessionCookie(req);

    if (token) {
      await this.sessions.close(token);
    }

    clearSessionCookie(res);
  }

  @AuthThrottle('PASSWORD_RESET')
  @UseGuards(AccountThrottlerGuard)
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto): Promise<OkResponse> {
    await this.authService.forgotPassword(dto);
    return { ok: true };
  }

  @AuthThrottle('PASSWORD_RESET')
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<OkResponse> {
    await this.authService.resetPassword(dto);
    return { ok: true };
  }

  @AuthThrottle('LINK')
  @HttpCode(200)
  @Post('verify-email')
  async verifyEmail(@Body() { token }: TokenDto): Promise<OkResponse> {
    await this.emailVerification.verify(token);
    return { ok: true };
  }

  /** What the invitation is for. A POST, so that no log keeps the token. */
  @AuthThrottle('LINK')
  @HttpCode(200)
  @Post('invitations/preview')
  previewInvitation(@Body() { token }: TokenDto): Promise<InvitationPreview> {
    return this.invitations.preview(token);
  }

  @AuthThrottle('LINK')
  @Post('invitations/accept')
  async acceptInvitation(
    @Body() dto: AcceptInvitationDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const session = await this.invitations.accept(
      dto,
      req.header('user-agent'),
    );

    return this.replaceSession(req, res, session);
  }

  /** The cookie of the previous session is lost: it must not stay open. */
  private async replaceSession(
    req: Request,
    res: Response,
    session: IssuedSession,
  ): Promise<LoginResponse> {
    const previous = readSessionCookie(req);

    if (previous) {
      await this.sessions.close(previous);
    }

    return respond(res, session);
  }
}

function respond(
  res: Response,
  { accessToken, refresh }: IssuedSession,
): LoginResponse {
  setSessionCookie(res, refresh.token, refresh.expiresAt);
  res.setHeader('Cache-Control', 'no-store');

  return { accessToken };
}
