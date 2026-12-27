import type {
  Offer,
  PlanStatus,
  ReadOnlyReason,
  WorkspaceUsage,
} from "@/features/workspace-plan/types";

export type Page<T> = {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type WorkspaceStatusFilter = PlanStatus | "CLOSED";

export type PlatformOverview = {
  companies: number;
  newCompanies: number;
  pilots: number;
  trials: number;
  trialsEnding: number;
  paying: number;
  pastDue: number;
  ended: number;
  leaving: number;
  monthlyRevenue: { currency: string; amount: number }[];
};

export type PlatformWorkspace = {
  id: number;
  name: string;
  createdAt: string;
  closedAt: string | null;
  owner: { email: string; name: string | null } | null;
  plan: {
    status: PlanStatus;
    isReadOnly: boolean;
    reason: ReadOnlyReason | null;
    readOnlyFrom: string | null;
    offer: { id: number; name: string } | null;
    trialEndsAt: string | null;
    endsAt: string | null;
    hasSubscription: boolean;
    stripeCustomerId: string | null;
  };
};

export type PlatformAction = {
  id: number;
  action: string;
  reason: string | null;
  createdAt: string;
  staffUser: { id: number; email: string };
};

export type PlatformWorkspaceDetails = PlatformWorkspace & {
  usage: WorkspaceUsage;
  failedJobs: number;
  failedEmails: number;
  isPaidOnline: boolean;
  supportUntil: string | null;
  actions: PlatformAction[];
};

export type JournalEntry = PlatformAction & {
  tenant: { id: number; name: string } | null;
};

export type PlatformOffer = Offer & {
  stripePriceId: string | null;
  isPublic: boolean;
  position: number;
  _count: { plans: number };
};

export type SaveOfferRequest = Omit<PlatformOffer, "_count" | "id">;

export type SetPlanRequest = {
  reason: string;
  status: "PILOT" | "TRIALING";
  offerId?: number;
  trialEndsAt?: string;
};
