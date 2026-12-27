import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ThrottlerModule } from '@nestjs/throttler';

import { AccountThrottlerGuard } from './account-throttler.guard';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailModule } from '../email/email.module';
import { EmailVerificationService } from './email-verification.service';
import { InvitationAcceptanceService } from './invitation-acceptance.service';
import { JwtStrategy } from './jwt.strategy';
import {
  authThrottleSkipIf,
  resolveThrottleLimit,
  resolveThrottleTtlMilliseconds,
} from './auth-throttle.config';
import { getJwtSecret } from './jwt-secret';
import { SessionsService } from './sessions.service';
import { TwoFactorService } from './two-factor.service';

@Module({
  imports: [
    // Register Passport with JWT as default strategy
    PassportModule.register({ defaultStrategy: 'jwt' }),

    ThrottlerModule.forRoot([
      {
        ttl: resolveThrottleTtlMilliseconds('USER'),
        limit: resolveThrottleLimit('USER'),
        skipIf: authThrottleSkipIf,
      },
    ]),

    // Configure JWT module (signing + expiration)
    EmailModule,

    JwtModule.register({
      secret: getJwtSecret(),
      signOptions: {
        // The dashboard gets a new one from the session cookie.
        expiresIn: '15m',
      },
    }),
  ],

  // Handles /auth routes (login)
  controllers: [AuthController],

  // Auth logic and JWT validation
  providers: [
    AccountThrottlerGuard,
    AuthService,
    EmailVerificationService,
    InvitationAcceptanceService,
    JwtStrategy,
    SessionsService,
    TwoFactorService,
  ],

  // Expose auth modules to other parts of the app
  exports: [
    EmailVerificationService,
    InvitationAcceptanceService,
    JwtModule,
    PassportModule,
    SessionsService,
    ThrottlerModule,
    TwoFactorService,
  ],
})
export class AuthModule {}
