"use client";

import type { Permission } from "@/features/auth/permissions";
import { selectAuthSession } from "@/features/auth/selectors";
import { useAppSelector } from "@/store/hooks";

/** Whether to show what needs a permission. The API checks it again. */
export function useCan(): (permission: Permission) => boolean {
  const permissions = useAppSelector(selectAuthSession)?.permissions;

  return (permission) => permissions?.includes(permission) ?? false;
}
