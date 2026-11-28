"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { ArrowUp } from "lucide-react";

export interface SortableColumn<T> {
  key: string;
  label: string;
  type: "text" | "number";
  align?: "left" | "right";
  sortable?: boolean;
  sortValue?: (row: T) => string | number | null | undefined;
  render: (row: T) => ReactNode;
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function SortableTable<T>({
  caption,
  rows,
  columns,
  rowKey,
  initialSortKey,
  initialDirection = "descending",
  pinLast,
  emptyMessage = "No records available for this timeframe yet.",
}: {
  caption: string;
  rows: T[];
  columns: SortableColumn<T>[];
  rowKey: (row: T, index: number) => string;
  initialSortKey?: string;
  initialDirection?: "ascending" | "descending";
  pinLast?: (row: T) => boolean;
  emptyMessage?: string;
}) {
  const captionId = useId();
  const [sortKey, setSortKey] = useState<string | null>(initialSortKey ?? null);
  const [direction, setDirection] = useState<"ascending" | "descending">(
    initialDirection,
  );
  const [announcement, setAnnouncement] = useState("");

  const sortedRows = useMemo(() => {
    if (!sortKey) {
      if (!pinLast) return rows;
      return [...rows].sort((a, b) => (pinLast(a) ? 1 : 0) - (pinLast(b) ? 1 : 0));
    }
    const col = columns.find((c) => c.key === sortKey);
    if (!col || !col.sortValue) return rows;

    const factor = direction === "ascending" ? 1 : -1;
    return [...rows].sort((a, b) => {
      if (pinLast) {
        const pa = pinLast(a) ? 1 : 0;
        const pb = pinLast(b) ? 1 : 0;
        if (pa !== pb) return pa - pb;
      }
      const va = col.sortValue!(a);
      const vb = col.sortValue!(b);
      if (col.type === "number") {
        const na = typeof va === "number" ? va : -Infinity;
        const nb = typeof vb === "number" ? vb : -Infinity;
        return factor * (na - nb);
      }
      return factor * collator.compare(String(va ?? ""), String(vb ?? ""));
    });
  }, [rows, columns, sortKey, direction, pinLast]);

  function handleSort(col: SortableColumn<T>) {
    if (!col.sortable || !col.sortValue) return;
    const nextDir: "ascending" | "descending" =
      sortKey === col.key
        ? direction === "ascending"
          ? "descending"
          : "ascending"
        : "ascending";
    setSortKey(col.key);
    setDirection(nextDir);
    setAnnouncement(
      `Sorted by ${col.label}, ${nextDir}, ${rows.length} rows`,
    );
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-10 text-center text-sm text-[var(--text-muted)]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <div role="status" className="sr-only-status">
        {announcement}
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        className="table-wrapper"
      >
        <table className="raily-table min-w-[640px] text-left text-sm">
          <caption id={captionId} className="sr-only">
            {caption}
          </caption>
          <thead>
            <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                const alignClass =
                  col.align === "right" ? "text-right" : "text-left";
                const canSort = Boolean(col.sortable && col.sortValue);

                return (
                  <th
                    key={col.key}
                    scope="col"
                    data-type={col.type}
                    aria-sort={isSorted ? direction : undefined}
                    className={`border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] ${alignClass} ${
                      canSort ? "p-0" : "px-4 py-3"
                    }`}
                  >
                    {canSort ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col)}
                        className={`inline-flex min-h-[38px] w-full items-center gap-1.5 px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#003875] ${
                          col.align === "right"
                            ? "justify-end"
                            : "justify-start"
                        }`}
                      >
                        <span>{col.label}</span>
                        <ArrowUp
                          className="sort-indicator h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {sortedRows.map((row, idx) => (
              <tr
                key={rowKey(row, idx)}
                className="transition-colors hover:bg-[var(--bg-subtle)]/45"
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-4 py-3.5 align-middle ${
                      col.align === "right"
                        ? "text-right tabular-nums"
                        : "text-left"
                    }`}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
