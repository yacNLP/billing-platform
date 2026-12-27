"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import type { SentInvitation } from "@/features/team/types";

/** Without email delivery, the admin hands the link over. */
export function InvitationLink({ invitation }: { invitation: SentInvitation }) {
  const { t } = useI18n();
  const [isCopied, setIsCopied] = useState(false);

  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-slate-600">
        {t("This server sends no email. Give this link to")}{" "}
        <strong className="text-slate-950">{invitation.email}</strong>{" "}
        {t("yourself: it creates their account, and is shown only once.")}
      </p>
      <input
        aria-label={t("Invitation link")}
        className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm text-slate-950"
        onFocus={(event) => event.target.select()}
        readOnly
        value={invitation.link ?? ""}
      />
      <button
        className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
        onClick={async () => {
          await navigator.clipboard.writeText(invitation.link ?? "");
          setIsCopied(true);
        }}
        type="button"
      >
        {isCopied ? t("Copied") : t("Copy the link")}
      </button>
    </div>
  );
}
