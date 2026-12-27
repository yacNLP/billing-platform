import { Injectable, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { Inject } from '@nestjs/common';
import { Request } from 'express';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.type';

export const SYSTEM_ACTOR = 'system';
/** A customer of the company, signed in to the portal. */
export const CUSTOMER_ACTOR = 'customer';

interface TenantAwareRequest extends Request {
  tenantId?: number;
  user?: AuthenticatedUser;
  // Set by the server only: for its own work, or once the session of the portal
  // was checked. Never read from what the request contains.
  actor?: typeof SYSTEM_ACTOR | typeof CUSTOMER_ACTOR;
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

  // Scheduled work and the customers have no user account.
  getAuditActorUserId(): number | null {
    return this.request.actor ? null : this.getActorUserId();
  }

  /** True for what a customer does on the portal. */
  isCustomer(): boolean {
    return this.request.actor === CUSTOMER_ACTOR;
  }
}
