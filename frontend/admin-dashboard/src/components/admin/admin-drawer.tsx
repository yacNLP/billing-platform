"use client";

import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

type AdminDrawerProps = {
  children: ReactNode;
  description?: string;
  isOpen: boolean;
  title: string;
  onClose: () => void;
};

export function AdminDrawer({ isOpen, ...props }: AdminDrawerProps) {
  // Mounted only while open, so that each opening starts afresh.
  return isOpen ? <OpenDrawer {...props} /> : null;
}

function OpenDrawer({
  children,
  description,
  title,
  onClose,
}: Omit<AdminDrawerProps, "isOpen">) {
  const hasInput = useRef(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const requestClose = useCallback(() => {
    if (hasInput.current) {
      setIsConfirming(true);
    } else {
      onClose();
    }
  }, [onClose]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        requestClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [requestClose]);

  return (
    <div
      aria-labelledby="admin-drawer-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-sm"
      role="dialog"
    >
      <div aria-hidden="true" className="absolute inset-0" />

      <aside className="relative flex h-full w-full max-w-xl flex-col border-l border-[var(--color-border)] bg-white shadow-[0_24px_80px_rgba(15,23,42,0.24)]">
        <header className="border-b border-[var(--color-border)] px-6 py-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h2
                className="text-2xl font-semibold tracking-tight text-slate-950"
                id="admin-drawer-title"
              >
                {title}
              </h2>
              {description ? (
                <p className="text-sm leading-6 text-slate-600">{description}</p>
              ) : null}
            </div>

            <button
              className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent)]"
              onClick={requestClose}
              type="button"
            >
              Close
            </button>
          </div>

          {isConfirming ? (
            <div
              className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3"
              role="alert"
            >
              <p className="text-sm text-amber-900">
                Close without saving? What you typed will be lost.
              </p>
              <div className="mt-3 flex gap-3">
                <button
                  className="rounded-xl bg-amber-700 px-3 py-2 text-sm font-medium text-white transition hover:bg-amber-800"
                  onClick={onClose}
                  type="button"
                >
                  Close without saving
                </button>
                <button
                  autoFocus
                  className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  onClick={() => setIsConfirming(false)}
                  type="button"
                >
                  Keep editing
                </button>
              </div>
            </div>
          ) : null}
        </header>

        <div
          className="flex-1 overflow-y-auto px-6 py-6"
          onInput={() => {
            hasInput.current = true;
          }}
        >
          {children}
        </div>
      </aside>
    </div>
  );
}
