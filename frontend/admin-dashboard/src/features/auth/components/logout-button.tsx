"use client";

import { useRouter } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { useToast } from "@/components/admin/toast-provider";
import { endSession } from "@/features/auth/auth-actions";
import { useLogoutMutation } from "@/features/auth/auth-api";
import { useAppDispatch } from "@/store/hooks";

export function LogoutButton() {
  const { t } = useI18n();
  const dispatch = useAppDispatch();
  const router = useRouter();
  const { showToast } = useToast();
  const [logout, { isLoading }] = useLogoutMutation();

  async function handleLogout() {
    try {
      await logout().unwrap();
    } catch {
      // The session is still open on the server: pretending otherwise would
      // leave it to the next person on this computer.
      showToast(t("Unable to sign out. Check your connection."), "error");
      return;
    }

    endSession(dispatch);
    router.replace("/login");
  }

  return (
    <button
      className="rounded-2xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 disabled:opacity-60"
      disabled={isLoading}
      onClick={handleLogout}
      type="button"
    >
      {t("Logout")}
    </button>
  );
}
