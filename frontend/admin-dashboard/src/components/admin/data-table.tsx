import type { ReactNode } from "react";

export type TableColumn = {
  isNumber?: boolean;
  label: string;
};

type DataTableProps = {
  /** Read by screen readers. */
  caption: string;
  columns: TableColumn[];
  /** The totals, for example. */
  footer?: ReactNode[];
  rows: { cells: ReactNode[]; key: number | string }[];
};

/** For figures to compare. It scrolls by itself on a small screen. */
export function DataTable({ caption, columns, footer, rows }: DataTableProps) {
  // The first column stays in view when the others scroll.
  const alignment = (index: number) =>
    `${columns[index].isNumber ? "text-right tabular-nums" : "text-left"} ${
      index === 0 ? "sticky left-0 bg-inherit" : ""
    }`;

  return (
    <div
      aria-label={caption}
      className="overflow-x-auto rounded-[1.25rem] border border-[var(--color-border)]"
      role="region"
      tabIndex={0}
    >
      <table className="w-full whitespace-nowrap bg-white text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="whitespace-normal text-xs text-slate-600">
          <tr className="bg-[var(--color-surface)] align-bottom">
            {columns.map(({ label }, index) => (
              <th
                className={`px-3 py-3 font-semibold ${alignment(index)}`}
                key={label}
                scope="col"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--color-border)] text-slate-800">
          {rows.map(({ cells, key }) => (
            <tr className="bg-white" key={key}>
              {cells.map((cell, index) =>
                index === 0 ? (
                  <th
                    className={`px-3 py-3 font-medium ${alignment(index)}`}
                    key={columns[index].label}
                    scope="row"
                  >
                    {cell}
                  </th>
                ) : (
                  <td
                    className={`px-3 py-3 ${alignment(index)}`}
                    key={columns[index].label}
                  >
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
        {footer ? (
          <tfoot className="border-t border-[var(--color-border)] font-semibold text-slate-950">
            <tr className="bg-white">
              {footer.map((cell, index) => (
                <td
                  className={`px-3 py-3 ${alignment(index)}`}
                  key={columns[index].label}
                >
                  {cell}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
