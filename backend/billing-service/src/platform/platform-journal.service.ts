import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { PlatformPageDto } from './dto/platform.dto';

export type PlatformActionName =
  | 'offer.created'
  | 'offer.updated'
  | 'support.left'
  | 'support.entered'
  | 'workspace.plan_set'
  | 'workspace.plan_synced'
  | 'workspace.reopened';

/** What the staff of RevenueOps did. It is only added to. */
@Injectable()
export class PlatformJournal {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    tx: Prisma.TransactionClient,
    entry: {
      staffUserId: number;
      action: PlatformActionName;
      tenantId?: number;
      reason?: string;
      metadata?: Prisma.InputJsonValue;
    },
  ): Promise<void> {
    await tx.platformAction.create({ data: entry });
  }

  async findAll({ page, pageSize }: PlatformPageDto) {
    const [total, data] = await this.prisma.$transaction([
      this.prisma.platformAction.count(),
      this.prisma.platformAction.findMany({
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          action: true,
          reason: true,
          metadata: true,
          createdAt: true,
          staffUser: { select: { id: true, email: true } },
          tenant: { select: { id: true, name: true } },
        },
      }),
    ]);

    return {
      data,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }
}
