"use client";

import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useToast } from "@/components/admin/toast-provider";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import {
  accountApi,
  useConfirmTwoFactorMutation,
  useDisableTwoFactorMutation,
  useRenewRecoveryCodesMutation,
  useStartTwoFactorMutation,
} from "@/features/account/account-api";
import { QrCode } from "@/features/account/components/qr-code";
import { RecoveryCodes } from "@/features/account/components/recovery-codes";
import type { Account, PasswordAndCode } from "@/features/account/types";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { useAppDispatch } from "@/store/hooks";

const buttonClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50";

/** Below, asking for new codes is suggested. */
const FEW_CODES = 3;

const FORMS = {
  enable: "Turn on two-factor authentication",
  codes: "New recovery codes",
  disable: "Turn off two-factor authentication",
} satisfies Record<string, MessageKey>;

export function TwoFactorSection({ account }: { account: Account }) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const dispatch = useAppDispatch();
  const [openForm, setOpenForm] = useState<keyof typeof FORMS | null>(null);
  const { isEnabled, recoveryCodesLeft } = account.twoFactor;

  function close(message?: string) {
    setOpenForm(null);
    // Also when the drawer is closed before the end: it may already be on.
    dispatch(accountApi.util.invalidateTags(["Account"]));

    if (message) {
      showToast(message);
    }
  }

  return (
    <>
      <p className="text-sm leading-6 text-slate-600">
        {t(
          "At each sign in, a code of your phone is asked after the password. Whoever finds your password cannot get in without your phone.",
        )}
      </p>
      <p className="mt-3 text-sm font-semibold text-slate-950">
        {isEnabled ? t("Two-factor on") : t("Two-factor off")}
      </p>
      {isEnabled ? (
        <p
          className={`mt-1 text-sm ${
            recoveryCodesLeft <= FEW_CODES ? "text-amber-800" : "text-slate-600"
          }`}
        >
          {t("{count} recovery code left|{count} recovery codes left", {
            count: recoveryCodesLeft,
          })}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-3">
        {isEnabled ? (
          <>
            <button
              className={buttonClassName}
              onClick={() => setOpenForm("codes")}
              type="button"
            >
              {t("New recovery codes")}
            </button>
            <button
              className="rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50"
              onClick={() => setOpenForm("disable")}
              type="button"
            >
              {t("Turn off")}
            </button>
          </>
        ) : (
          <button
            className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
            onClick={() => setOpenForm("enable")}
            type="button"
          >
            {t("Turn on two-factor authentication")}
          </button>
        )}
      </div>

      <AdminDrawer
        isOpen={openForm !== null}
        onClose={() => close()}
        title={openForm ? t(FORMS[openForm]) : ""}
      >
        {openForm === "enable" ? (
          <EnableForm onDone={close} />
        ) : openForm === "codes" ? (
          <RenewCodesForm onDone={close} />
        ) : (
          <DisableForm onDone={close} />
        )}
      </AdminDrawer>
    </>
  );
}

type StepProps = { onDone: (message: string) => void };

function EnableForm({ onDone }: StepProps) {
  const { t } = useI18n();
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(
    null,
  );
  const [codes, setCodes] = useState<string[] | null>(null);

  if (codes) {
    return (
      <RecoveryCodes
        codes={codes}
        onKept={() => onDone(t("Two-factor authentication is on."))}
      />
    );
  }

  return setup ? (
    <ScanForm onConfirmed={setCodes} setup={setup} />
  ) : (
    <PasswordStep onStarted={setSetup} />
  );
}

function PasswordStep({
  onStarted,
}: {
  onStarted: (setup: { secret: string; url: string }) => void;
}) {
  const { t } = useI18n();
  const [currentPassword, setCurrentPassword] = useState("");
  const [start, { isLoading }] = useStartTwoFactorMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    onStarted(await start({ currentPassword }).unwrap());
    return "";
  }, ignore);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-700">
        {t(
          "You need an authentication app on your phone: Google Authenticator, Microsoft Authenticator, 2FAS, or your password manager.",
        )}
      </p>
      <PasswordField onChange={setCurrentPassword} value={currentPassword} />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading} loadingLabel={t("Loading...")}>
        {t("Continue")}
      </SubmitButton>
    </form>
  );
}

function ScanForm({
  onConfirmed,
  setup,
}: {
  onConfirmed: (codes: string[]) => void;
  setup: { secret: string; url: string };
}) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [confirm, { isLoading }] = useConfirmTwoFactorMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    const { recoveryCodes } = await confirm({ code: code.trim() }).unwrap();
    onConfirmed(recoveryCodes);
    return "";
  }, ignore);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-700">
        {t(
          "Scan this image with the app, then type the 6-digit code that it shows.",
        )}
      </p>
      <QrCode label={t("QR code for the app")} value={setup.url} />
      <div>
        <p className="text-sm text-slate-600">
          {t("The app cannot scan it? Type this key instead:")}
        </p>
        <p className="mt-1 break-all font-mono text-sm font-semibold text-slate-950">
          {setup.secret.match(/.{1,4}/g)?.join(" ")}
        </p>
      </div>
      <CodeField onChange={setCode} value={code} />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Turn on")}</SubmitButton>
    </form>
  );
}

function RenewCodesForm({ onDone }: StepProps) {
  const { t } = useI18n();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [renew, { isLoading }] = useRenewRecoveryCodesMutation();

  return codes ? (
    <RecoveryCodes
      codes={codes}
      onKept={() => onDone(t("Recovery codes replaced."))}
    />
  ) : (
    <ConfirmForm
      isLoading={isLoading}
      message={t("The codes that you have now stop working.")}
      onSubmit={async (body) => {
        const { recoveryCodes } = await renew(body).unwrap();
        setCodes(recoveryCodes);
      }}
      submitLabel={t("Get new codes")}
    />
  );
}

function DisableForm({ onDone }: StepProps) {
  const { t } = useI18n();
  const [disable, { isLoading }] = useDisableTwoFactorMutation();

  return (
    <ConfirmForm
      isLoading={isLoading}
      message={t(
        "Your password alone will then open your account. Without your phone, type a recovery code.",
      )}
      onSubmit={async (body) => {
        await disable(body).unwrap();
        onDone(t("Two-factor authentication is off."));
      }}
      submitLabel={t("Turn off")}
    />
  );
}

function ConfirmForm({
  isLoading,
  message,
  onSubmit,
  submitLabel,
}: {
  isLoading: boolean;
  message: string;
  onSubmit: (body: PasswordAndCode) => Promise<void>;
  submitLabel: string;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [code, setCode] = useState("");
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await onSubmit({ currentPassword, code: code.trim() });
    return "";
  }, ignore);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-700">{message}</p>
      <PasswordField onChange={setCurrentPassword} value={currentPassword} />
      <CodeField onChange={setCode} value={code} />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{submitLabel}</SubmitButton>
    </form>
  );
}

type ValueProps = { onChange: (value: string) => void; value: string };

function PasswordField(props: ValueProps) {
  const { t } = useI18n();

  return (
    <FormField
      {...props}
      autoComplete="current-password"
      label={t("Current password")}
      required
      type="password"
    />
  );
}

function CodeField(props: ValueProps) {
  const { t } = useI18n();

  return (
    <FormField
      {...props}
      autoComplete="one-time-code"
      label={t("Code of the app")}
      required
    />
  );
}

/** The step that follows says enough. */
function ignore() {}
