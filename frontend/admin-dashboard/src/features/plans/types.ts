export type BillingInterval = "DAY" | "WEEK" | "MONTH" | "YEAR";

/** The plan of a subscription, as the lists show it. */
export type PlanSummary = {
  id: number;
  code: string;
  name: string;
  product: { id: number; name: string };
};

export type Plan = {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  productId: number;
  product: { id: number; name: string; isActive: boolean };
  amount: number;
  currency: string;
  interval: BillingInterval;
  intervalCount: number;
  trialDays: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PlansListResponse = {
  data: Plan[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type PlansQueryParams = {
  page?: number;
  pageSize?: number;
  search?: string;
  productId?: number;
  active?: "true" | "false";
  currency?: string;
  sort?: "id" | "code" | "name" | "amount" | "createdAt";
  order?: "asc" | "desc";
};
