import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, User } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { errorMessage } from '../common/error.util';
import { getFrontendUrl } from '../config/env';
import {
  passwordResetEmail,
  securityNoticeEmail,
} from '../email/account-emails';
import { EmailOutboxService } from '../email/email-outbox.service';
import { toLocale } from '../email/email-template';
import { PrismaService } from '../prisma.service';
import { auditAccount } from './account-audit';
import { acceptTerms } from '../terms/terms';
import { createWorkspace, ownerOf } from './create-workspace';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SecondFactorDto } from './dto/second-factor.dto';
import { SignupDto } from './dto/signup.dto';
import { EmailVerificationService } from './email-verification.service';
import { hashPassword, isPasswordValid } from './password';
import { createSecretToken, hashSecretToken } from './secret-token';
import { IssuedSession, SessionsService } from './sessions.service';
import type { SecondFactorResponse } from './types/auth-response.type';
import { tooManyCodes, TwoFactorService } from './two-factor.service';

const RESET_VALID_MINUTES = 30;
const RESET_RESEND_DELAY_MS = 60_000;
/** To find the phone, not to keep the page open. */
const SECOND_FACTOR_VALID = '5m';
const SECOND_FACTOR = 'second-factor';
const INVALID_RESET_TOKEN = 'Invalid or expired password reset token';

type SecondFactorClaims = {
  sub: number;
  tokenVersion: number;
  purpose: typeof SECOND_FACTOR;
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly emailVerification: EmailVerificationService,
    private readonly outbox: EmailOutboxService,
    private readonly twoFactor: TwoFactorService,
    private readonly jwt: JwtService,
  ) {}

  async signup(dto: SignupDto, userAgent?: string): Promise<IssuedSession> {
    const password = await hashPassword(dto.password);

    try {
      const { user, emailId } = await this.prisma.$transaction(async (tx) => {
        const { email, locale, name } = dto;
        const tenantId = await createWorkspace(tx, {
          ...dto,
          billingEmail: dto.billingEmail ?? email,
        });
        const user = await tx.user.create({
          data: {
            email,
            password,
            name,
            locale,
            tenantId,
            memberships: { create: ownerOf(tenantId) },
          },
        });
        await acceptTerms(tx, {
          tenantId,
          userId: user.id,
          version: dto.acceptedTerms,
        });
        const emailId = await this.emailVerification.request(
          tx,
          user,
          user.email,
        );

        return { user, emailId };
      });

      this.outbox.deliverSoon(emailId);

      return await this.sessions.open(user, userAgent);
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email already registered');
      }

      throw error;
    }
  }

  async login(
    email: string,
    password: string,
    userAgent?: string,
  ): Promise<IssuedSession | SecondFactorResponse> {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    const isValid = await isPasswordValid(password, user?.password);

    if (!user || !isValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (await this.twoFactor.isEnabled(user.id)) {
      // Opens nothing: it has no session, so no route accepts it as a token.
      return {
        secondFactorToken: this.jwt.sign(
          {
            sub: user.id,
            tokenVersion: user.tokenVersion,
            purpose: SECOND_FACTOR,
          } satisfies SecondFactorClaims,
          { expiresIn: SECOND_FACTOR_VALID },
        ),
      };
    }

    return this.signIn(user, userAgent, false);
  }

  /** The second step, for who turned it on. */
  async loginWithCode(
    { code, secondFactorToken }: SecondFactorDto,
    userAgent?: string,
  ): Promise<IssuedSession> {
    const user = await this.findBySecondFactorToken(secondFactorToken);
    const result = await this.twoFactor.verify(user, code);

    if (result === 'blocked') {
      throw tooManyCodes();
    }

    if (result === 'wrong') {
      throw new UnauthorizedException('The code is not correct');
    }

    return this.signIn(user, userAgent, true);
  }

  private async findBySecondFactorToken(token: string): Promise<User> {
    const claims = await this.jwt
      .verifyAsync<Partial<SecondFactorClaims>>(token)
      .catch(() => null);
    const user =
      claims?.purpose === SECOND_FACTOR
        ? await this.prisma.user.findUnique({ where: { id: claims.sub } })
        : null;

    // Another password since then: the first step has to be done again.
    if (!user || user.tokenVersion !== claims?.tokenVersion) {
      throw new UnauthorizedException('Sign in again');
    }

    return user;
  }

  private async signIn(
    user: User,
    userAgent: string | undefined,
    withCode: boolean,
  ): Promise<IssuedSession> {
    // The version read together with the password: if the password changes during
    // this login, the token is already revoked when it is issued.
    const session = await this.sessions.open(user, userAgent);
    await auditAccount(this.prisma, user, AuditLogAction.AuthSignedIn, {
      withCode,
    });

    return session;
  }

  async forgotPassword({ email }: ForgotPasswordDto): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (user) {
      // Not awaited: the work done for a known account, or its failure, must not
      // show in the response, which would reveal that the account exists.
      void this.sendPasswordReset(user).catch((error: unknown) => {
        this.logger.error(
          `password reset request failed userId=${user.id}: ${errorMessage(error)}`,
        );
      });
    }
  }

  private async sendPasswordReset(user: User): Promise<void> {
    const now = Date.now();
    const recent = await this.prisma.passwordResetToken.count({
      where: {
        userId: user.id,
        usedAt: null,
        expiresAt: { gt: new Date(now) },
        createdAt: { gt: new Date(now - RESET_RESEND_DELAY_MS) },
      },
    });

    // Somebody who repeats the request cannot fill the mailbox of the user.
    if (recent > 0) {
      return;
    }

    const { token, tokenHash } = createSecretToken();
    const expiresAt = new Date(now + RESET_VALID_MINUTES * 60_000);
    const emailId = await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.deleteMany({
        where: {
          OR: [{ expiresAt: { lt: new Date() } }, { usedAt: { not: null } }],
        },
      });
      await tx.passwordResetToken.create({
        data: { userId: user.id, tokenHash, expiresAt },
      });
      await auditAccount(tx, user, AuditLogAction.AuthPasswordResetRequested);

      return this.outbox.queue(tx, {
        tenantId: user.tenantId,
        kind: 'password_reset',
        recipient: user.email,
        expiresAt,
        ...passwordResetEmail(
          toLocale(user.locale),
          `${getFrontendUrl()}/reset-password?token=${token}`,
          RESET_VALID_MINUTES,
        ),
      });
    });

    await this.outbox.deliver(emailId);
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const tokenHash = hashSecretToken(dto.token);
    const now = new Date();
    const password = await hashPassword(dto.password);

    const noticeId = await this.prisma.$transaction(async (tx) => {
      const resetToken = await tx.passwordResetToken.findFirst({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        include: { user: true },
      });

      if (!resetToken) {
        throw new BadRequestException(INVALID_RESET_TOKEN);
      }

      // Of simultaneous requests with the same token, only one gets through.
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: resetToken.id, usedAt: null },
        data: { usedAt: now },
      });

      if (claimed.count === 0) {
        throw new BadRequestException(INVALID_RESET_TOKEN);
      }

      const { user } = resetToken;
      await tx.user.update({
        where: { id: user.id },
        data: {
          password,
          tokenVersion: { increment: 1 },
          // The link was opened from the mailbox.
          emailVerifiedAt: user.emailVerifiedAt ?? now,
        },
      });
      await this.sessions.revoke({ userId: user.id }, tx);
      // An intruder may have asked to change the address.
      await tx.emailVerificationToken.deleteMany({
        where: { userId: user.id },
      });
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });
      await auditAccount(tx, user, AuditLogAction.AuthPasswordResetCompleted);

      return this.outbox.queue(tx, {
        tenantId: user.tenantId,
        kind: 'security_notice',
        recipient: user.email,
        ...securityNoticeEmail(toLocale(user.locale), 'password'),
      });
    });

    this.outbox.deliverSoon(noticeId);
  }
}
