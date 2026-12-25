"use client";

import { useState } from "react";

import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { PageHeader } from "@/components/admin/page-header";
import { useToast } from "@/components/admin/toast-provider";
import {
  useRunExpireEndedSubscriptionsJobMutation,
  useRunGenerateDueInvoicesJobMutation,
  useRunMarkOverdueInvoicesJobMutation,
  useRunRenewDueSubscriptionsJobMutation,
  useRunUpdatePastDueSubscriptionsJobMutation,
} from "@/features/admin-jobs/admin-jobs-api";
import { RenewalPreview } from "@/features/admin-jobs/components/renewal-preview";
import type { JobSummary } from "@/features/admin-jobs/types";
import { getErrorMessage } from "@/lib/api-error";

export function AdminJobsPanel() {
  const [
    runMarkOverdueInvoicesJob,
    {
      data: overdueResult,
      error: overdueError,
      isLoading: isRunningOverdueInvoices,
    },
  ] = useRunMarkOverdueInvoicesJobMutation();
  const [
    runUpdatePastDueSubscriptionsJob,
    {
      data: pastDueResult,
      error: pastDueError,
      isLoading: isRunningPastDueSubscriptions,
    },
  ] = useRunUpdatePastDueSubscriptionsJobMutation();
  const [
    runExpireEndedSubscriptionsJob,
    {
      data: expirationResult,
      error: expirationError,
      isLoading: isRunningExpiration,
    },
  ] = useRunExpireEndedSubscriptionsJobMutation();
  const [
    runRenewDueSubscriptionsJob,
    {
      data: renewalResult,
      error: renewalError,
      isLoading: isRunningRenewal,
    },
  ] = useRunRenewDueSubscriptionsJobMutation();
  const [
    runGenerateDueInvoicesJob,
    {
      data: generationResult,
      error: generationError,
      isLoading: isRunningGeneration,
    },
  ] = useRunGenerateDueInvoicesJobMutation();

  return (
    <main className="pb-8 pt-2">
      <section className="w-full space-y-8">
        <div className="rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
          <PageHeader
            eyebrow="Admin Jobs"
            title="Operations"
            description="Run controlled billing operations and review the operation result."
          />
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <JobCard
            actionLabel="Run job"
            confirmationMessage="This will mark issued invoices past their due date as overdue."
            description="Find issued invoices whose due date is already in the past and mark them as overdue."
            error={overdueError}
            isLoading={isRunningOverdueInvoices}
            onRun={() => runMarkOverdueInvoicesJob().unwrap()}
            result={overdueResult}
            successMessage="Overdue invoice job completed."
            title="Mark overdue invoices"
          />
          <JobCard
            actionLabel="Run job"
            confirmationMessage="This will move active subscriptions with unpaid overdue invoices to past due, and reactivate past due subscriptions that are now settled."
            description="Mark active subscriptions with an unpaid overdue invoice as past due, and reactivate those whose overdue invoices are settled."
            error={pastDueError}
            isLoading={isRunningPastDueSubscriptions}
            onRun={() => runUpdatePastDueSubscriptionsJob().unwrap()}
            result={pastDueResult}
            successMessage="Past due subscription job completed."
            title="Update past due subscriptions"
          />
          <JobCard
            actionLabel="Run job"
            confirmationMessage="This will expire subscriptions set not to renew whose last period has ended."
            description="End the subscriptions that were set to cancel at period end and whose last period is over."
            error={expirationError}
            isLoading={isRunningExpiration}
            onRun={() => runExpireEndedSubscriptionsJob().unwrap()}
            result={expirationResult}
            successMessage="Subscription expiration job completed."
            title="Expire ended subscriptions"
          />
          <JobCard
            actionLabel="Start with a dry run"
            description="Renew active and past due subscriptions whose current period has ended. Review what will be billed first, above all for those that missed several periods. Suspended ones are never billed."
            error={renewalError}
            isLoading={isRunningRenewal}
            onRun={(catchUpConfirmation) =>
              runRenewDueSubscriptionsJob({ catchUpConfirmation }).unwrap()
            }
            result={renewalResult}
            successMessage="Subscription renewal job completed."
            title="Renew due subscriptions"
          />
          <JobCard
            actionLabel="Run job"
            confirmationMessage="This will generate missing invoices for current subscription periods."
            description="Generate the missing invoice for the current subscription period without duplicating an already billed period."
            error={generationError}
            isLoading={isRunningGeneration}
            onRun={() => runGenerateDueInvoicesJob().unwrap()}
            result={generationResult}
            successMessage="Invoice generation job completed."
            title="Generate due invoices"
          />
        </div>
      </section>
    </main>
  );
}

type JobCardProps = {
  title: string;
  description: string;
  /** When missing, a dry run is shown before the confirmation. */
  confirmationMessage?: string;
  actionLabel: string;
  isLoading: boolean;
  result?: JobSummary;
  error?: unknown;
  onRun: (dryRunConfirmation?: string) => Promise<JobSummary>;
  successMessage: string;
};

function JobCard({
  title,
  description,
  confirmationMessage,
  actionLabel,
  isLoading,
  result,
  error,
  onRun,
  successMessage,
}: JobCardProps) {
  const [isConfirming, setIsConfirming] = useState(false);
  const { showToast } = useToast();

  async function handleConfirmRun(dryRunConfirmation?: string) {
    try {
      const { failed } = await onRun(dryRunConfirmation);

      if (failed > 0) {
        showToast(`Job completed with ${failed} failed item(s).`, "error");
        return;
      }

      showToast(successMessage);
    } catch {
      // RTK Query exposes the error through the card error state.
    } finally {
      setIsConfirming(false);
    }
  }

  return (
    <section className="rounded-[1.75rem] border border-[var(--color-border)] bg-white/90 p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
      <div className="space-y-3">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
          {title}
        </h2>
        <p className="text-sm leading-6 text-slate-600">{description}</p>
      </div>

      {isConfirming && !confirmationMessage ? (
        <RenewalPreview
          isRunning={isLoading}
          onClose={() => setIsConfirming(false)}
          onConfirm={handleConfirmRun}
        />
      ) : isConfirming && confirmationMessage ? (
        <div className="mt-6">
          <ConfirmActionPanel
            confirmLabel="Confirm run"
            isLoading={isLoading}
            message={confirmationMessage}
            onCancel={() => setIsConfirming(false)}
            onConfirm={() => handleConfirmRun()}
            title={`Run ${title.toLowerCase()}?`}
            variant="warning"
          />
        </div>
      ) : (
        <div className="mt-6 flex items-center gap-3">
          <button
            className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isLoading}
            onClick={() => setIsConfirming(true)}
            type="button"
          >
            {isLoading ? "Running..." : actionLabel}
          </button>
        </div>
      )}

      {result ? (
        <dl
          className={`mt-6 grid gap-3 rounded-[1.25rem] border ${
            result.failed > 0
              ? "border-red-200 bg-red-50"
              : "border-emerald-200 bg-emerald-50"
          } p-4 sm:grid-cols-4`}>
          <SummaryItem label="Scanned" value={result.scanned} />
          <SummaryItem label="Updated" value={result.updated} />
          <SummaryItem label="Skipped" value={result.skipped} />
          <SummaryItem label="Failed" value={result.failed} />
        </dl>
      ) : null}

      {error ? (
        <p className="mt-6 rounded-[1.25rem] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {getErrorMessage(error, "Unable to run this job.")}
        </p>
      ) : null}
    </section>
  );
}

type SummaryItemProps = {
  label: string;
  value: number;
};

function SummaryItem({ label, value }: SummaryItemProps) {
  return (
    <div>
      <dt className="text-sm font-medium text-slate-600">{label}</dt>
      <dd className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
        {value}
      </dd>
    </div>
  );
}
