import type { Prisma } from '@prisma/client';

/** What a list shows of the records it refers to, to avoid a request for each. */
export const CUSTOMER_SUMMARY = {
  select: { id: true, name: true, email: true },
} satisfies Prisma.CustomerDefaultArgs;

export const PLAN_SUMMARY = {
  select: {
    id: true,
    code: true,
    name: true,
    product: { select: { id: true, name: true } },
  },
} satisfies Prisma.PlanDefaultArgs;

export function customerMatches(search: string): Prisma.CustomerWhereInput {
  return {
    OR: [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ],
  };
}
