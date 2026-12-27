import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Offer, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { StripeClient } from '../stripe/stripe-client.service';
import { SaveOfferDto } from './dto/save-offer.dto';

const ORDER = [
  { position: 'asc' },
  { id: 'asc' },
] satisfies Prisma.OfferOrderByWithRelationInput[];

export type PublicOffer = Pick<
  Offer,
  | 'amount'
  | 'code'
  | 'currency'
  | 'description'
  | 'descriptionEn'
  | 'id'
  | 'interval'
  | 'maxCustomers'
  | 'maxMembers'
  | 'name'
  | 'trialDays'
>;

const PUBLIC_FIELDS = {
  id: true,
  code: true,
  name: true,
  description: true,
  descriptionEn: true,
  amount: true,
  currency: true,
  interval: true,
  trialDays: true,
  maxCustomers: true,
  maxMembers: true,
} satisfies Prisma.OfferSelect;

/** What RevenueOps sells, as decided in the internal administration. */
@Injectable()
export class OffersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeClient,
  ) {}

  findPublic(): Promise<PublicOffer[]> {
    return this.prisma.offer.findMany({
      where: { isPublic: true },
      orderBy: ORDER,
      select: PUBLIC_FIELDS,
    });
  }

  findAll() {
    return this.prisma.offer.findMany({
      orderBy: ORDER,
      include: { _count: { select: { plans: true } } },
    });
  }

  async create(
    tx: Prisma.TransactionClient,
    dto: SaveOfferDto,
  ): Promise<Offer> {
    return tx.offer.create({ data: await this.toData(dto) });
  }

  /** The new limits also apply to those who already have this offer. */
  async update(
    tx: Prisma.TransactionClient,
    id: number,
    dto: SaveOfferDto,
  ): Promise<Offer> {
    const existing = await tx.offer.findUnique({ where: { id } });

    if (!existing) {
      throw new NotFoundException(`Offer with id=${id} not found`);
    }

    if (
      existing.stripePriceId &&
      existing.stripePriceId !== (dto.stripePriceId ?? null) &&
      (await tx.workspacePlan.count({
        where: { offerId: id, stripeSubscriptionId: { not: null } },
      })) > 0
    ) {
      throw new ConflictException(
        'Companies pay for this offer: create another one for a new price',
      );
    }

    return tx.offer.update({ where: { id }, data: await this.toData(dto) });
  }

  /** What is displayed is what Stripe collects: its price wins. */
  private async toData(
    dto: SaveOfferDto,
  ): Promise<Prisma.OfferUncheckedCreateInput> {
    const { stripePriceId } = dto;
    const data = {
      ...dto,
      amount: dto.amount ?? null,
      maxCustomers: dto.maxCustomers ?? null,
      maxMembers: dto.maxMembers ?? null,
      stripePriceId: stripePriceId ?? null,
    };

    if (!stripePriceId) {
      return data;
    }

    const price = await this.stripe.ask('price', (api) =>
      api.prices.retrieve(stripePriceId),
    );
    const { recurring, unit_amount: amount } = price;

    if (
      !price.active ||
      amount === null ||
      !recurring ||
      recurring.usage_type !== 'licensed' ||
      recurring.interval_count !== 1 ||
      !['month', 'year'].includes(recurring.interval)
    ) {
      throw new BadRequestException(
        'The Stripe price must be active, fixed, and monthly or yearly',
      );
    }

    return {
      ...data,
      amount,
      currency: price.currency.toUpperCase(),
      interval: recurring.interval === 'month' ? 'MONTH' : 'YEAR',
    };
  }
}
