/** One drawing for each entry of the menu, in the current color. */
const paths: Record<string, string> = {
  dashboard: "M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-3H4z",
  "revenue-actions": "M5 12l4 4L19 6M5 20h14",
  customers:
    "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 6M18 14.5c1.8.9 3 3 3 5.5",
  subscriptions:
    "M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5",
  invoices: "M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7",
  payments: "M3 6h18v12H3zM3 10h18M7 15h4",
  products: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
  plans: "M4 4h8l8 8-8 8-8-8zM8 8h.01",
  reports: "M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6",
  accounting: "M5 3h14v18H5zM8 7h8M8 12h2M12 12h2M8 16h2M12 16h2M16 12v4",
  "admin-jobs": "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  team: "M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 20c0-3.9 3.1-7 7-7s7 3.1 7 7",
  "audit-logs": "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  settings: "M4 7h10M18 7h2M16 5v4M4 17h2M10 17h10M8 15v4",
  "platform-workspaces":
    "M4 21V5l8-2v18M12 9h8v12M4 21h16M7 8h2M7 12h2M7 16h2M15 13h2M15 17h2",
  "platform-offers": "M4 4h8l8 8-8 8-8-8zM8 8h.01",
  "platform-actions": "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
};

export function NavigationIcon({ id }: { id: string }) {
  return (
    <svg
      aria-hidden="true"
      className="h-[1.15rem] w-[1.15rem]"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.7}
      viewBox="0 0 24 24"
    >
      <path d={paths[id]} />
    </svg>
  );
}
