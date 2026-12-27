export type PlanStatus = "PILOT" | "TRIALING" | "ACTIVE" | "PAST_DUE" | "ENDED";

export type ReadOnlyReason = "TRIAL_ENDED" | "UNPAID" | "ENDED";

/** What RevenueOps sells. */
export type Offer = {
  id: number;
  code: string;
  name: string;
  description: string;
  descriptionEn: string;
  /** In minor units, without VAT. Null: on request. */
  amount: number | null;
  currency: string;
  interval: "MONTH" | "YEAR";
  trialDays: number;
  /** Null: no limit. */
  maxCustomers: number | null;
  maxMembers: number | null;
};

export type WorkspaceUsage = { customers: number; members: number };

export type WorkspacePlan = {
  status: PlanStatus;
  isReadOnly: boolean;
  /** Why the workspace is read-only, or why it will be. */
  reason: ReadOnlyReason | null;
  readOnlyFrom: string | null;
  offer: Offer | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  endsAt: string | null;
  usage: WorkspaceUsage;
  offers: Offer[];
  canSubscribe: boolean;
  canManage: boolean;
  hasSubscription: boolean;
};

export type SupportAccess = { expiresAt: string | null };
