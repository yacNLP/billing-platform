import { Injectable, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { Inject } from '@nestjs/common';
import { Request } from 'express';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.type';

export const SYSTEM_ACTOR = 'system';

interface TenantAwareRequest extends Request {
  tenantId?: number;
  user?: AuthenticatedUser;
  // Set only by the billing scheduler, never from an HTTP request.
  actor?: typeof SYSTEM_ACTOR;
}

@Injectable({ scope: Scope.REQUEST })
export class TenantContext {
  constructor(@Inject(REQUEST) private readonly request: TenantAwareRequest) {}

  getTenantId(): number {
    if (!this.request.tenantId) {
      throw new Error('Tenant not resolved');
    }
    return this.request.tenantId;
  }

  getActorUserId(): number {
    if (!this.request.user?.id) {
      throw new Error('Actor user not resolved');
    }

    return this.request.user.id;
  }

  getSessionId(): number {
    if (!this.request.user?.sessionId) {
      throw new Error('Session not resolved');
    }

    return this.request.user.sessionId;
  }

  // Scheduled work has no user: its audit entries are attributed to the system.
  getAuditActorUserId(): number | null {
    return this.request.actor === SYSTEM_ACTOR ? null : this.getActorUserId();
  }
}
