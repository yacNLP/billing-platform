import type { InvoiceStatus } from "@/features/invoices/types";
import type { Subscription } from "@/features/subscriptions/types";

export type CustomerSummary = {
  id: number;
  name: string;
  email: string;
};

/** What a customer owes and paid, in one currency. */
export type CustomerBalance = {
  currency: string;
  paid: number;
  due: number;
  /** The part of what is due whose date has passed. */
  overdue: number;
};

export type CustomerActivity = {
  subscriptions: number;
  /** The most recent ones, 50 at most. */
  liveSubscriptions: Omit<
    Subscription,
    "customer" | "isReplaced" | "isUpcoming"
  >[];
  invoices: Record<InvoiceStatus, number>;
  balances: CustomerBalance[];
};

export type Customer = {
  id: number;
  name: string;
  email: string;
  createdAt: string;
};

export type CustomersQueryParams = {
  page?: number;
  pageSize?: number;
  search?: string;
  sortBy?: "name" | "email" | "createdAt";
  order?: "asc" | "desc";
};

export type CustomersListResponse = {
  data: Customer[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
