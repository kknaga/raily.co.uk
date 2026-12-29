"use client";

import {
  useCallback,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { ArrowDownUp, ArrowUp, ChevronDown } from "lucide-react";

interface PersistedSort {
  key: string;
  direction: "ascending" | "descending";
}

const SORT_CHANGE_EVENT = "raily:table-sort-change";
const sortSnapshotCache = new Map<
  string,
  { raw: string | null; parsed: PersistedSort | null }
>();

function readPersistedSort(storageKey: string | null): PersistedSort | null {
  if (!storageKey || typeof window === "undefined") return null;
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(storageKey);
  } catch {
    return null;
  }
  const cached = sortSnapshotCache.get(storageKey);
  if (cached && cached.raw === raw) {
    return cached.parsed;
  }
  let parsed: PersistedSort | null = null;
  if (raw) {
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      if (
        typeof obj?.key === "string" &&
        (obj.direction === "ascending" || obj.direction === "descending")
      ) {
        parsed = { key: obj.key, direction: obj.direction };
      }
    } catch {
      parsed = null;
    }
  }
  sortSnapshotCache.set(storageKey, { raw, parsed });
  return parsed;
}

function writePersistedSort(
  storageKey: string | null,
  value: PersistedSort,
): void {
  if (!storageKey || typeof window === "undefined") return;
  try {
    const raw = JSON.stringify(value);
    window.sessionStorage.setItem(storageKey, raw);
    sortSnapshotCache.set(storageKey, { raw, parsed: value });
    window.dispatchEvent(new Event(SORT_CHANGE_EVENT));
  } catch {
    // Ignore restricted sessionStorage
  }
}

function subscribeSortStore(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(SORT_CHANGE_EVENT, cb);
  return () => window.removeEventListener(SORT_CHANGE_EVENT, cb);
}

export type MobileColumnRole = "title" | "badge" | "summary" | "detail";

export interface SortableColumn<T> {
  key: string;
  label: string;
  type: "text" | "number";
  align?: "left" | "right";
  sortable?: boolean;
  sortValue?: (row: T) => string | number | null | undefined;
  render: (row: T) => ReactNode;
  mobileRole?: MobileColumnRole;
  mobileLabel?: string;
  mobileFullWidth?: boolean;
}

const collator = new Intl.Collator("en-GB", {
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
  mobileDetailsLabel = "More stats",
  persistKey,
  initialLimit,
}: {
  caption: string;
  rows: T[];
  columns: SortableColumn<T>[];
  rowKey: (row: T, index: number) => string;
  initialSortKey?: string;
  initialDirection?: "ascending" | "descending";
  pinLast?: (row: T) => boolean;
  emptyMessage?: string;
  mobileDetailsLabel?: string;
  persistKey?: string;
  initialLimit?: number;
}) {
  const [, startTransition] = useTransition();
  const [expanded, setExpanded] = useState(false);
  const pathname = usePathname();
  const captionId = useId();
  const mobileSortId = useId();
  const storageKey = persistKey ? `raily:sort:${pathname}:${persistKey}` : null;
  const persistedSort = useSyncExternalStore(
    subscribeSortStore,
    useCallback(() => readPersistedSort(storageKey), [storageKey]),
    () => null,
  );
  const [localSort, setLocalSort] = useState<{
    scope: string | null;
    sort: PersistedSort;
  } | null>(null);
  const effectiveSort =
    persistedSort ??
    (localSort && localSort.scope === storageKey ? localSort.sort : null);
  const validPersistedKey =
    effectiveSort && columns.some((c) => c.key === effectiveSort.key && c.sortable)
      ? effectiveSort
      : null;
  const sortKey = validPersistedKey?.key ?? initialSortKey ?? null;
  const direction = validPersistedKey?.direction ?? initialDirection;
  const [announcement, setAnnouncement] = useState("");

  function commitSort(nextKey: string, nextDir: "ascending" | "descending") {
    const next: PersistedSort = { key: nextKey, direction: nextDir };
    startTransition(() => {
      setLocalSort({ scope: storageKey, sort: next });
      writePersistedSort(storageKey, next);
    });
  }

  const sortableColumns = useMemo(
    () => columns.filter((c) => Boolean(c.sortable && c.sortValue)),
    [columns],
  );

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

  const { titleCol, badgeCols, summaryCols, detailCols } = useMemo(() => {
    const hasExplicitRoles = columns.some((c) => c.mobileRole != null);
    const resolvedTitle =
      columns.find((c) => c.mobileRole === "title") ?? columns[0];
    const resolvedBadges = hasExplicitRoles
      ? columns.filter((c) => c.mobileRole === "badge" && c !== resolvedTitle)
      : [];
    const baseSummary = hasExplicitRoles
      ? columns.filter((c) => c.mobileRole === "summary" && c !== resolvedTitle)
      : columns.slice(1, 3);
    const baseDetail = hasExplicitRoles
      ? columns.filter(
          (c) =>
            (c.mobileRole === "detail" || !c.mobileRole) && c !== resolvedTitle,
        )
      : columns.slice(3);

    // Promote actively sorted detail column into summary so mobile sort stays visible
    const activeDetailCol = sortKey
      ? baseDetail.find((c) => c.key === sortKey)
      : undefined;
    const promotedSummary = activeDetailCol
      ? [...baseSummary, activeDetailCol]
      : baseSummary;
    const remainingDetail = activeDetailCol
      ? baseDetail.filter((c) => c !== activeDetailCol)
      : baseDetail;

    return {
      titleCol: resolvedTitle,
      badgeCols: resolvedBadges,
      summaryCols: promotedSummary,
      detailCols: remainingDetail,
    };
  }, [columns, sortKey]);

  function handleSort(col: SortableColumn<T>) {
    if (!col.sortable || !col.sortValue) return;
    const nextDir: "ascending" | "descending" =
      sortKey === col.key
        ? direction === "ascending"
          ? "descending"
          : "ascending"
        : col.type === "number"
          ? "descending"
          : "ascending";
    commitSort(col.key, nextDir);
    setAnnouncement(
      `Sorted by ${col.label}, ${nextDir}, ${rows.length} rows`,
    );
  }

  function handleMobileSelectSort(nextKey: string) {
    const col = sortableColumns.find((c) => c.key === nextKey);
    if (!col) return;
    const nextDir: "ascending" | "descending" =
      col.type === "number" ? "descending" : "ascending";
    commitSort(col.key, nextDir);
    setAnnouncement(
      `Sorted by ${col.label}, ${nextDir}, ${rows.length} rows`,
    );
  }

  function handleToggleDirection() {
    const activeCol =
      sortableColumns.find((c) => c.key === sortKey) ?? sortableColumns[0];
    if (!activeCol) return;
    const nextDir: "ascending" | "descending" =
      direction === "ascending" ? "descending" : "ascending";
    commitSort(activeCol.key, nextDir);
    setAnnouncement(
      `Sorted by ${activeCol.label}, ${nextDir}, ${rows.length} rows`,
    );
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-10 text-center text-sm text-[var(--text-muted)]">
        {emptyMessage}
      </div>
    );
  }

  const activeSortCol =
    sortableColumns.find((c) => c.key === sortKey) ?? sortableColumns[0];
  const directionLabel =
    activeSortCol?.type === "text"
      ? direction === "ascending"
        ? "A–Z"
        : "Z–A"
      : direction === "ascending"
        ? "Low–High"
        : "High–Low";

  const isTruncated =
    initialLimit != null &&
    initialLimit > 0 &&
    !expanded &&
    sortedRows.length > initialLimit;
  const visibleRows = isTruncated
    ? sortedRows.slice(0, initialLimit)
    : sortedRows;

  return (
    <div>
      <div role="status" className="sr-only-status">
        {announcement}
      </div>

      {/* Mobile card list with progressive disclosure (zero horizontal scroll) */}
      <div className="space-y-3 md:hidden">
        {sortableColumns.length > 0 ? (
          <div className="flex items-center justify-between gap-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <ArrowDownUp
                className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <label htmlFor={mobileSortId} className="sr-only">
                Sort {caption}
              </label>
              <select
                id={mobileSortId}
                value={sortKey ?? sortableColumns[0]?.key ?? ""}
                onChange={(e) => handleMobileSelectSort(e.target.value)}
                className="min-h-10 w-full min-w-0 appearance-none rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-base font-medium text-[var(--text-primary)] focus:border-[var(--rail-blue)] focus:outline-none focus:ring-1 focus:ring-[var(--rail-blue)]"
              >
                {sortableColumns.map((col) => (
                  <option key={col.key} value={col.key}>
                    Sort: {col.mobileLabel ?? col.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleToggleDirection}
              aria-label={`Toggle sort direction (${directionLabel})`}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)]"
            >
              <ArrowUp
                className={`h-3.5 w-3.5 transition-transform ${
                  direction === "descending" ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
              <span>{directionLabel}</span>
            </button>
          </div>
        ) : null}

        <ul aria-label={caption} className="space-y-3">
          {visibleRows.map((row, idx) => (
            <li
              key={rowKey(row, idx)}
              className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">{titleCol.render(row)}</div>
                {badgeCols.length > 0 ? (
                  <div className="flex shrink-0 flex-col items-end gap-1.5 text-right tabular-nums">
                    {badgeCols.map((col) => (
                      <div key={col.key}>{col.render(row)}</div>
                    ))}
                  </div>
                ) : null}
              </div>

              {summaryCols.length > 0 ? (
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)] pt-3">
                  {summaryCols.map((col) => (
                    <div
                      key={col.key}
                      className={`min-w-0 rounded-[2px] border border-[var(--border-subtle)]/70 bg-[var(--bg-page)] px-3 py-2 ${
                        col.mobileFullWidth ? "col-span-2" : ""
                      }`}
                    >
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                        {col.mobileLabel ?? col.label}
                      </p>
                      <div className="mobile-card-cell mt-0.5 text-xs font-medium text-[var(--text-primary)] tabular-nums">
                        {col.render(row)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {detailCols.length > 0 ? (
                <details className="group mt-3 border-t border-[var(--border-subtle)] pt-2.5">
                  <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-[var(--text-muted)] select-none hover:text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
                    <span>{mobileDetailsLabel ?? `More stats (${detailCols.length})`}</span>
                    <ChevronDown
                      className="h-4 w-4 shrink-0 transition-transform duration-150 group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <dl className="mt-2.5 grid grid-cols-2 gap-2.5">
                    {detailCols.map((col) => (
                      <div
                        key={col.key}
                        className={`min-w-0 rounded-[2px] border border-[var(--border-subtle)]/70 bg-[var(--bg-subtle)]/55 px-3 py-2 ${
                          col.mobileFullWidth || col.type === "text"
                            ? "col-span-2"
                            : ""
                        }`}
                      >
                        <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                          {col.mobileLabel ?? col.label}
                        </dt>
                        <dd className="mobile-card-cell mt-0.5 text-xs text-[var(--text-primary)] tabular-nums">
                          {col.render(row)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      {/* Desktop data table */}
      <div className="hidden overflow-hidden rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] md:block">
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
              <tr className="border-b border-[var(--border-strong)]/25 bg-[var(--bg-subtle)]/80 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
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
                      className={`border-b border-[var(--border-strong)]/25 bg-[var(--bg-subtle)] ${alignClass} ${
                        canSort ? "p-0" : "px-4 py-3"
                      }`}
                    >
                      {canSort ? (
                        <button
                          type="button"
                          onClick={() => handleSort(col)}
                          className={`inline-flex min-h-[38px] w-full items-center gap-1.5 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--rail-blue)] ${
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
              {visibleRows.map((row, idx) => (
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

      {isTruncated ? (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => startTransition(() => setExpanded(true))}
            className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)]"
          >
            Show all {sortedRows.length.toLocaleString("en-GB")} rows
          </button>
        </div>
      ) : null}
    </div>
  );
}
