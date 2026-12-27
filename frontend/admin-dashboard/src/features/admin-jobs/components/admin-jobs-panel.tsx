"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { PageHeader } from "@/components/admin/page-header";
import { useToast } from "@/components/admin/toast-provider";
import { useRunJobMutation } from "@/features/admin-jobs/admin-jobs-api";
import { JobRuns } from "@/features/admin-jobs/components/job-runs";
import { RenewalPreview } from "@/features/admin-jobs/components/renewal-preview";
import { jobLabels } from "@/features/admin-jobs/labels";
import type { JobName } from "@/features/admin-jobs/types";

export function AdminJobsPanel() {
  const { t } = useI18n();
  return (
    <main className="pb-8 pt-2">
      <section className="w-full space-y-8">
        <div className="rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
          <PageHeader
            eyebrow={t("Automatic tasks")}
            title={t("Automatic tasks")}
            description={t(
              "Run the billing operations by hand, in this order, and follow those of the schedule.",
            )}
          />
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <JobCard
            confirmationMessage={t(
              "This will charge the due invoices of the customers who accepted automatic payments, for real if Stripe is not in test mode.",
            )}
            description={t(
              "Charge the due invoices of the customers who accepted automatic payments, and check with Stripe the payments and refunds in progress.",
            )}
            job="collect-payments"
          />
          <JobCard
            confirmationMessage={t(
              "This will mark issued invoices past their due date as overdue.",
            )}
            description={t(
              "Find issued invoices whose due date is already in the past and mark them as overdue.",
            )}
            job="mark-overdue-invoices"
          />
          <JobCard
            confirmationMessage={t(
              "This will move active subscriptions with unpaid overdue invoices to past due, and reactivate past due subscriptions that are now settled.",
            )}
            description={t(
              "Mark active subscriptions with an unpaid overdue invoice as past due, and reactivate those whose overdue invoices are settled.",
            )}
            job="update-past-due-subscriptions"
          />
          <JobCard
            confirmationMessage={t(
              "This will generate missing invoices for current subscription periods.",
            )}
            description={t(
              "Generate the missing invoice for the current subscription period without duplicating an already billed period.",
            )}
            job="generate-due-invoices"
          />
          <JobCard
            confirmationMessage={t(
              "This will expire subscriptions set not to renew whose last period has ended.",
            )}
            description={t(
              "End the subscriptions that were set to cancel at period end and whose last period is over.",
            )}
            job="expire-ended-subscriptions"
          />
          <JobCard
            description={t(
              "Renew active and past due subscriptions whose current period has ended. Review what will be billed first, above all for those that missed several periods. Suspended ones are never billed.",
            )}
            job="renew-due-subscriptions"
          />
          <JobCard
            confirmationMessage={t(
              "This will email the new invoices that nobody sent yet to their customers, if the automatic sending is on in the settings.",
            )}
            description={t(
              "Email each new invoice to its customer, once. It does nothing unless the settings turn it on.",
            )}
            job="send-invoices"
          />
          <JobCard
            confirmationMessage={t(
              "This will send the new electronic invoices to the platform, if the settings say so, and read what became of the others.",
            )}
            description={t(
              "Exchange with the approved platform: new documents, payments, and statuses. It does nothing until a platform is connected.",
            )}
            job="exchange-e-invoices"
          />
          <JobCard
            confirmationMessage={t(
              "This will email the reminders whose day has come to the customers, if there are any in the settings.",
            )}
            description={t(
              "Remind the customers of what remains to pay, on the days chosen in the settings.",
            )}
            job="send-reminders"
          />
        </div>

        <JobRuns />
      </section>
    </main>
  );
}

type JobCardProps = {
  job: JobName;
  description: string;
  /** When missing, a dry run is shown before the confirmation. */
  confirmationMessage?: string;
};

function JobCard({ job, description, confirmationMessage }: JobCardProps) {
  const { getErrorMessage, t } = useI18n();
  const title = t(jobLabels[job]);
  const [isConfirming, setIsConfirming] = useState(false);
  const { showToast } = useToast();
  const [runJob, { data: result, error, isLoading }] = useRunJobMutation();

  async function handleConfirmRun(catchUpConfirmation?: string) {
    try {
      const { failed, status } = await runJob({
        job,
        catchUpConfirmation,
      }).unwrap();

      if (status === "QUEUED" || status === "RUNNING") {
        showToast(t("The job goes on. The journal shows its result."));
      } else if (failed > 0) {
        showToast(
          t(
            "Job completed, except for {count} item.|Job completed, except for {count} items.",
            { count: failed },
          ),
          "error",
        );
      } else {
        showToast(t("Job completed."));
      }
    } catch {
      // RTK Query exposes the error through the card error state.
    } finally {
      setIsConfirming(false);
    }
  }

  return (
    <section className="rounded-[1.75rem] border border-[var(--color-border)] bg-white/90 p-4 sm:p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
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
            confirmLabel={t("Confirm run")}
            isLoading={isLoading}
            message={confirmationMessage}
            onCancel={() => setIsConfirming(false)}
            onConfirm={() => handleConfirmRun()}
            title={t("Run “{job}”?", { job: title })}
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
            {isLoading
              ? t("Running...")
              : confirmationMessage
                ? t("Run job")
                : t("Start with a dry run")}
          </button>
        </div>
      )}

      {result?.finishedAt ? (
        <dl
          className={`mt-6 grid gap-3 rounded-[1.25rem] border ${
            result.failed > 0
              ? "border-red-200 bg-red-50"
              : "border-emerald-200 bg-emerald-50"
          } p-4 sm:grid-cols-4`}
        >
          <SummaryItem label={t("Scanned")} value={result.scanned} />
          <SummaryItem label={t("Updated")} value={result.updated} />
          <SummaryItem label={t("Skipped")} value={result.skipped} />
          <SummaryItem label={t("Failed")} value={result.failed} />
        </dl>
      ) : null}

      {error ? (
        <p
          className="mt-6 rounded-[1.25rem] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          role="alert"
        >
          {getErrorMessage(error, t("Unable to run this job."))}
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
      <dd className="break-words mt-2 text-2xl font-semibold tracking-tight text-slate-950">
        {value}
      </dd>
    </div>
  );
}
