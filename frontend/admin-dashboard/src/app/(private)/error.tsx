"use client";

import { useEffect } from "react";

/** A page that breaks leaves the menu usable. */
export default function PrivateError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main
      className="rounded-[2rem] border border-[var(--color-border)] bg-white p-5 sm:p-8"
      role="alert"
    >
      <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
        This page stopped working
      </h2>
      <p className="mt-3 text-base leading-7 text-slate-600">
        Nothing that you saved is lost. Try again, or open another page.
      </p>
      <button
        className="mt-6 rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
        onClick={reset}
        type="button"
      >
        Try again
      </button>
    </main>
  );
}
