import Link from "next/link";
import type { ReactNode } from "react";

/** From a page to the customer, the subscription or the invoice it names. */
export function TextLink({
  children,
  href,
}: {
  children: ReactNode;
  href: string;
}) {
  return (
    <Link
      className="text-[var(--color-accent)] underline-offset-4 hover:underline"
      href={href}
    >
      {children}
    </Link>
  );
}
