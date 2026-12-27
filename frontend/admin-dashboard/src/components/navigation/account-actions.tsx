"use client";

import { useGetAccountQuery } from "@/features/account/account-api";
import { WorkspaceSwitcher } from "@/features/account/components/workspace-switcher";
import { LogoutButton } from "@/features/auth/components/logout-button";

/** In the bar at the top, or in the menu of a phone. */
export function AccountActions() {
  const { data: account } = useGetAccountQuery();

  return (
    <>
      {account && !account.supportUntil ? <WorkspaceSwitcher /> : null}
      <LogoutButton />
    </>
  );
}
