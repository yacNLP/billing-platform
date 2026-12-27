"use client";

import type { PropsWithChildren } from "react";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { selectAuthStatus } from "@/features/auth/selectors";
import { useAppSelector } from "@/store/hooks";

export function ProtectedRoute({ children }: PropsWithChildren) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const status = useAppSelector(selectAuthStatus);

  useEffect(() => {
    if (status === "anonymous") {
      const searchParams = new URLSearchParams({ next: pathname });
      router.replace(`/login?${searchParams.toString()}`);
    }
  }, [pathname, router, status]);

  if (status === "loading") {
    return <FullScreenMessage message={t("Checking session...")} />;
  }

  if (status === "anonymous") {
    return <FullScreenMessage message={t("Redirecting to login...")} />;
  }

  return <>{children}</>;
}

function FullScreenMessage({ message }: { message: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-[0.2em] text-[var(--color-accent)]">
        {message}
      </p>
    </div>
  );
}
