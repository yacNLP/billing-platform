"use client";

import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useI18n } from "@/i18n/i18n";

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
  const { t } = useI18n();
  const panelRef = useRef<HTMLElement>(null);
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
    const opener = document.activeElement;
    const panel = panelRef.current;

    // Unless a field of the form already took it.
    if (panel && !panel.contains(opener)) {
      panel.focus();
    }

    return () => {
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        requestClose();
      } else if (event.key === "Tab" && panelRef.current) {
        keepFocusIn(panelRef.current, event);
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [requestClose]);

  // Out of its parent: a blurred card would keep it inside itself.
  return createPortal(
    <div
      aria-labelledby="admin-drawer-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-sm"
      role="dialog"
    >
      <div aria-hidden="true" className="absolute inset-0" />

      <aside
        ref={panelRef}
        tabIndex={-1}
        className="relative flex h-full w-full max-w-xl flex-col outline-none border-l border-[var(--color-border)] bg-white shadow-[0_24px_80px_rgba(15,23,42,0.24)]"
      >
        <header className="border-b border-[var(--color-border)] px-4 py-4 sm:px-6 sm:py-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h2
                className="text-2xl font-semibold tracking-tight text-slate-950"
                id="admin-drawer-title"
              >
                {title}
              </h2>
              {description ? (
                <p className="text-sm leading-6 text-slate-600">
                  {description}
                </p>
              ) : null}
            </div>

            <button
              className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent)]"
              onClick={requestClose}
              type="button"
            >
              {t("Close")}
            </button>
          </div>

          {isConfirming ? (
            <div
              className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3"
              role="alert"
            >
              <p className="text-sm text-amber-900">
                {t("Close without saving? What you typed will be lost.")}
              </p>
              <div className="mt-3 flex gap-3">
                <button
                  className="rounded-xl bg-amber-700 px-3 py-2 text-sm font-medium text-white transition hover:bg-amber-800"
                  onClick={onClose}
                  type="button"
                >
                  {t("Close without saving")}
                </button>
                <button
                  autoFocus
                  className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  onClick={() => setIsConfirming(false)}
                  type="button"
                >
                  {t("Keep editing")}
                </button>
              </div>
            </div>
          ) : null}
        </header>

        <div
          className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6"
          onInput={() => {
            hasInput.current = true;
          }}
        >
          {children}
        </div>
      </aside>
    </div>,
    document.body,
  );
}

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled)';

/** Tab goes from the last field to the first one, never to the page behind. */
function keepFocusIn(panel: HTMLElement, event: KeyboardEvent) {
  const items = panel.querySelectorAll<HTMLElement>(FOCUSABLE);
  const first = items[0];
  const last = items[items.length - 1];
  const current = document.activeElement;
  const isOutside = !panel.contains(current) || current === panel;

  if (event.shiftKey && (isOutside || current === first)) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && (isOutside || current === last)) {
    event.preventDefault();
    first?.focus();
  }
}
