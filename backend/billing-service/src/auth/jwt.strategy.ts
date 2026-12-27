import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { JwtPayloadSchema } from './types/jwt-payload.schema';
import { AuthenticatedUser } from './types/authenticated-user.type';
import { Role } from './role.enum';
import { getJwtSecret } from './jwt-secret';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: getJwtSecret(),
    });
  }

  validate(payload: unknown): AuthenticatedUser {
    const parsed = JwtPayloadSchema.safeParse(payload);

    if (!parsed.success) {
      throw new UnauthorizedException('Invalid token payload');
    }

    return {
      id: parsed.data.sub,
      sessionId: parsed.data.sid,
      tenantId: parsed.data.tenantId,
      role: parsed.data.role === 'ADMIN' ? Role.ADMIN : Role.USER,
      tokenVersion: parsed.data.tokenVersion,
      // The TenantGuard reads these in the database.
      isOwner: false,
      isStaff: false,
      supportGrantId: null,
      isWorkspaceReadOnly: false,
    };
  }
}
