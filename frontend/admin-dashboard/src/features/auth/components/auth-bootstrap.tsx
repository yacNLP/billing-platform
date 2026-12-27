"use client";

import { useEffect } from "react";

import { restoreSession } from "@/store/api/base-api";
import { useAppDispatch } from "@/store/hooks";

/** Where the earlier versions kept the access token. */
const LEGACY_STORAGE_KEY = "admin-dashboard.access-token";

/** After a reload, gets a new access token from the session cookie. */
export function AuthBootstrap() {
  const dispatch = useAppDispatch();

  useEffect(() => {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    void dispatch(restoreSession());
  }, [dispatch]);

  return null;
}
