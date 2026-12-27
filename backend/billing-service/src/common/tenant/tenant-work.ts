import { Injectable, Type } from '@nestjs/common';
import { ContextIdFactory, ModuleRef } from '@nestjs/core';
import { SYSTEM_ACTOR } from './tenant.context';

/**
 * Gives the services of a company to work that no signed in user asked for: a
 * job, an event from Stripe, a customer who opens an invoice.
 *
 * These services are request-scoped and read their tenant from the request, so
 * each call gets its own context and its own instances.
 */
@Injectable()
export class TenantWork {
  constructor(private readonly moduleRef: ModuleRef) {}

  resolve<T>(service: Type<T>, tenantId: number, userId?: number): Promise<T> {
    const contextId = ContextIdFactory.create();
    this.moduleRef.registerRequestByContextId(
      {
        tenantId,
        ...(userId === undefined
          ? { actor: SYSTEM_ACTOR }
          : { user: { id: userId, tenantId } }),
      },
      contextId,
    );

    return this.moduleRef.resolve(service, contextId, { strict: false });
  }
}
