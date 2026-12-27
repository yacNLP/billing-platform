"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import {
  FormError,
  FormField,
  SelectField,
  SubmitButton,
} from "@/components/admin/form-field";
import { PageHeader } from "@/components/admin/page-header";
import { StatePanel } from "@/components/admin/state-panel";
import { useToast } from "@/components/admin/toast-provider";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { applyAuthenticatedSession } from "@/features/auth/auth-actions";
import { buildSessionFromToken } from "@/features/auth/session";
import { PlanBadge } from "@/features/platform/components/plan-badge";
import { getActionLabel } from "@/features/platform/labels";
import {
  useEnterWorkspaceMutation,
  useGetPlatformOffersQuery,
  useGetPlatformWorkspaceQuery,
  useReopenWorkspaceMutation,
  useSetPlatformPlanMutation,
  useSyncPlatformPlanMutation,
} from "@/features/platform/platform-api";
import type { SetPlanRequest } from "@/features/platform/types";
import { useI18n } from "@/i18n/i18n";
import { useAppDispatch } from "@/store/hooks";

const buttonClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

type Drawer = "plan" | "reopen" | "visit";

export function PlatformWorkspace({ id }: { id: number }) {
  const { formatDate, formatDateTime, getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const { data: workspace, isError } = useGetPlatformWorkspaceQuery(id, {
    refetchOnMountOrArgChange: true,
  });
  const [sync, { isLoading: isSyncing }] = useSyncPlatformPlanMutation();
  const close = () => setDrawer(null);

  if (!workspace) {
    return (
      <StatePanel
        eyebrow={t("Internal administration")}
        message={isError ? t("This company does not exist.") : ""}
        title={t("Company")}
      />
    );
  }

  const { actions, closedAt, owner, plan, supportUntil, usage } = workspace;
  const details: [string, string][] = [
    [t("Owner"), owner?.email ?? t("No admin")],
    [t("Created on"), formatDate(workspace.createdAt)],
    [t("Customers"), String(usage.customers)],
    [t("Members and invitations"), String(usage.members)],
    [t("Failed jobs"), String(workspace.failedJobs)],
    [t("Emails not sent"), String(workspace.failedEmails)],
    [t("Online payments"), workspace.isPaidOnline ? t("Active") : t("No")],
    ...(plan.trialEndsAt
      ? [
          [t("End of the trial"), formatDate(plan.trialEndsAt)] as [
            string,
            string,
          ],
        ]
      : []),
    ...(plan.readOnlyFrom
      ? [
          [t("Read-only from"), formatDate(plan.readOnlyFrom)] as [
            string,
            string,
          ],
        ]
      : []),
    ...(plan.stripeCustomerId
      ? [[t("Stripe customer"), plan.stripeCustomerId] as [string, string]]
      : []),
  ];

  return (
    <main className="space-y-6 pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] sm:p-8">
        <Link
          className="mb-6 inline-block text-sm font-medium text-[var(--color-accent)] hover:underline"
          href="/platform/workspaces"
        >
          {t("Back to the companies")}
        </Link>
        <PageHeader
          action={<PlanBadge closedAt={closedAt} plan={plan} />}
          description={t("Company #{id}", { id })}
          eyebrow={t("Internal administration")}
          title={workspace.name}
        />
        <dl className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {details.map(([label, value]) => (
            <div
              className="min-w-0 rounded-2xl border border-[var(--color-border)] bg-white p-4"
              key={label}
            >
              <dt className="text-sm text-slate-600">{label}</dt>
              <dd className="mt-1 break-words font-semibold text-slate-950">
                {value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-6 flex flex-wrap gap-3">
          {plan.hasSubscription ? (
            <button
              className={buttonClassName}
              disabled={isSyncing}
              onClick={async () => {
                try {
                  await sync(id).unwrap();
                  showToast(t("Subscription up to date."));
                } catch (error) {
                  showToast(
                    getErrorMessage(error, t("Stripe does not answer.")),
                    "error",
                  );
                }
              }}
              type="button"
            >
              {t("Read the subscription at Stripe again")}
            </button>
          ) : (
            <button
              className={buttonClassName}
              onClick={() => setDrawer("plan")}
              type="button"
            >
              {t("Change the offer or the trial")}
            </button>
          )}
          {closedAt ? (
            <button
              className={buttonClassName}
              onClick={() => setDrawer("reopen")}
              type="button"
            >
              {t("Open the workspace again")}
            </button>
          ) : (
            <button
              className={buttonClassName}
              disabled={!supportUntil}
              onClick={() => setDrawer("visit")}
              type="button"
            >
              {t("Visit the workspace")}
            </button>
          )}
        </div>
        {closedAt ? null : (
          <p className="mt-3 text-sm leading-6 text-slate-600">
            {supportUntil
              ? t("The company lets the support in until {date}.", {
                  date: formatDateTime(supportUntil),
                })
              : t(
                  "The company has not opened its workspace to the support: an admin does it in Settings.",
                )}
          </p>
        )}
      </section>

      <section
        aria-labelledby="actions"
        className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] sm:p-8"
      >
        <h3 className="text-xl font-semibold text-slate-950" id="actions">
          {t("What the staff did here")}
        </h3>
        {actions.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">{t("Nothing yet.")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--color-border)]">
            {actions.map((action) => (
              <li className="py-3 text-sm" key={action.id}>
                <p className="font-medium text-slate-950">
                  {t(getActionLabel(action.action))}
                </p>
                <p className="text-slate-600">
                  {formatDateTime(action.createdAt)} · {action.staffUser.email}
                  {action.reason ? ` · ${action.reason}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AdminDrawer
        description={t(
          "The company sees the change and its reason in its audit logs.",
        )}
        isOpen={drawer === "plan"}
        onClose={close}
        title={t("Offer or trial")}
      >
        <PlanForm id={id} offerId={plan.offer?.id} onSaved={close} />
      </AdminDrawer>
      <AdminDrawer
        description={t(
          "Its members can sign in again. The billing goes on from where it stopped.",
        )}
        isOpen={drawer === "reopen"}
        onClose={close}
        title={t("Open the workspace again")}
      >
        <ReopenForm id={id} onSaved={close} />
      </AdminDrawer>
      <AdminDrawer
        description={t(
          "You read what an admin reads, and change nothing. The visit and its reason are in the audit logs of the company.",
        )}
        isOpen={drawer === "visit"}
        onClose={close}
        title={t("Visit the workspace")}
      >
        <VisitForm id={id} />
      </AdminDrawer>
    </main>
  );
}

function ReasonField({
  onChange,
  value,
}: {
  onChange: (value: string) => void;
  value: string;
}) {
  const { t } = useI18n();

  return (
    <FormField
      hint={t("The company can read it.")}
      label={t("Reason")}
      maxLength={500}
      minLength={3}
      onChange={onChange}
      required
      value={value}
    />
  );
}

function PlanForm({
  id,
  offerId,
  onSaved,
}: {
  id: number;
  offerId?: number;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const { data: offers = [] } = useGetPlatformOffersQuery();
  const [status, setStatus] = useState<SetPlanRequest["status"]>("TRIALING");
  const [offer, setOffer] = useState(offerId ? String(offerId) : "");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [setPlan, { isLoading }] = useSetPlatformPlanMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(
    async () => {
      await setPlan({
        id,
        body: {
          reason: reason.trim(),
          status,
          ...(offer && { offerId: Number(offer) }),
          ...(status === "TRIALING" && {
            // Until the end of that day, here.
            trialEndsAt: new Date(`${end}T23:59:59`).toISOString(),
          }),
        },
      }).unwrap();
      return t("Offer changed.");
    },
    (message) => {
      showToast(message);
      onSaved();
    },
  );

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <SelectField
        label={t("Kind of access")}
        onChange={setStatus}
        options={[
          { label: t("Trial until a date"), value: "TRIALING" },
          { label: t("Pilot, without an end"), value: "PILOT" },
        ]}
        value={status}
      />
      {status === "TRIALING" ? (
        <FormField
          label={t("Last day of the trial")}
          onChange={setEnd}
          required
          type="date"
          value={end}
        />
      ) : null}
      <SelectField
        hint={t("Its limits apply.")}
        label={t("Offer")}
        onChange={setOffer}
        options={[
          { label: t("None: no limit"), value: "" },
          ...offers.map(({ id: value, name }) => ({
            label: name,
            value: String(value),
          })),
        ]}
        value={offer}
      />
      <ReasonField onChange={setReason} value={reason} />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Save")}</SubmitButton>
    </form>
  );
}

function ReopenForm({ id, onSaved }: { id: number; onSaved: () => void }) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [reason, setReason] = useState("");
  const [reopen, { isLoading }] = useReopenWorkspaceMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(
    async () => {
      await reopen({ id, reason: reason.trim() }).unwrap();
      return t("Workspace open again.");
    },
    (message) => {
      showToast(message);
      onSaved();
    },
  );

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <ReasonField onChange={setReason} value={reason} />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>
        {t("Open the workspace again")}
      </SubmitButton>
    </form>
  );
}

function VisitForm({ id }: { id: number }) {
  const { t } = useI18n();
  const dispatch = useAppDispatch();
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [enter, { isLoading }] = useEnterWorkspaceMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(
    async () => {
      const { accessToken } = await enter({
        id,
        reason: reason.trim(),
      }).unwrap();
      return accessToken;
    },
    (accessToken) => {
      const session = buildSessionFromToken(accessToken);
      router.push("/dashboard");

      if (session) {
        applyAuthenticatedSession(dispatch, session);
      }
    },
  );

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <ReasonField onChange={setReason} value={reason} />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Start the visit")}</SubmitButton>
    </form>
  );
}
