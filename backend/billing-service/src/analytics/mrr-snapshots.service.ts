import { Injectable } from '@nestjs/common';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { getTenantCurrency } from '../tenant-settings/tenant-currency';
import { getMrr } from './mrr';

/**
 * Keeps the MRR of each day. Subscriptions only hold their current state, so
 * the MRR of a past day cannot be computed again.
 */
@Injectable()
export class MrrSnapshotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
  ) {}

  /** Can run several times a day: the last one is kept. */
  async recordToday(now = new Date()): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    const day = new Date(now.toISOString().slice(0, 10));

    await this.prisma.$transaction(async (tx) => {
      const totals = await getMrr(tx, tenantId, now);
      const currency = await getTenantCurrency(tx, tenantId);

      // A day without revenue is recorded too: it is not a missing day.
      if (!totals.some((total) => total.currency === currency)) {
        totals.push({ currency, activeMrr: 0, pastDueMrr: 0, suspendedMrr: 0 });
      }

      await tx.mrrSnapshot.deleteMany({
        where: {
          tenantId,
          day,
          currency: { notIn: totals.map((total) => total.currency) },
        },
      });

      for (const total of totals) {
        await tx.mrrSnapshot.upsert({
          where: {
            tenantId_day_currency: { tenantId, day, currency: total.currency },
          },
          create: { tenantId, day, ...total },
          update: total,
        });
      }
    });
  }
}
