"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { deriveStationBoardQuickDestinations } from "@/lib/commuter-cues";
import { formatTimeHm, trainClassToSlug } from "@/lib/format";
import type { StationBoardData, StationBoardRow } from "@/lib/queries/board";
import {
  getClientSavedStateSnapshot,
  getServerSavedStateSnapshot,
  subscribeSavedStore,
} from "@/lib/saved-rail";
import { replaceUrlParams } from "@/lib/url-state";
import { matchesSearchFields } from "@/lib/search-engine";
import { FormationBadge, PlatformTag, StatusBadge } from "./Badges";
import { OperatorLogo } from "./OperatorLogo";
import { SortableTable, type SortableColumn } from "./SortableTable";

type BoardFilter = "upcoming" | "earlier" | "all" | "delayed" | "short";

export function StationBoardExplorer({
  board,
  initialFilter,
  initialQuery = "",
}: {
  board: StationBoardData;
  initialFilter?: string;
  initialQuery?: string;
}) {
  const isToday = board.selectedDate === board.todayUk;
  const nowMs = Date.parse(board.nowIso);
  const cutoffMs = Number.isFinite(nowMs) ? nowMs - 10 * 60_000 : 0;

  const partition = useMemo(() => {
    if (!isToday) {
      return { upcoming: [] as StationBoardRow[], earlier: board.rows };
    }
    const upcoming: StationBoardRow[] = [];
    const earlier: StationBoardRow[] = [];
    for (const r of board.rows) {
      const schedMs = r.scheduledTime ? Date.parse(r.scheduledTime) : NaN;
      const isRunning = r.status === "running" && !r.actualTime && !r.isCancelled;
      if ((Number.isFinite(schedMs) && schedMs >= cutoffMs) || isRunning) {
        upcoming.push(r);
      } else {
        earlier.push(r);
      }
    }
    return { upcoming, earlier };
  }, [board.rows, isToday, cutoffMs]);

  const defaultFilter: BoardFilter =
    isToday && partition.upcoming.length > 0 ? "upcoming" : "all";

  const [filter, setFilter] = useState<BoardFilter>(() => {
    if (
      initialFilter === "upcoming" ||
      initialFilter === "earlier" ||
      initialFilter === "all" ||
      initialFilter === "delayed" ||
      initialFilter === "short"
    ) {
      return initialFilter;
    }
    return defaultFilter;
  });
  const [query, setQuery] = useState(initialQuery);
  const savedStore = useSyncExternalStore(
    subscribeSavedStore,
    getClientSavedStateSnapshot,
    getServerSavedStateSnapshot,
  );
  const quickDestinations = useMemo(
    () =>
      savedStore.mounted
        ? deriveStationBoardQuickDestinations({
            stationCode: board.station.crs ?? board.station.code,
            boardType: board.boardType,
            savedTrips: savedStore.trips,
            savedItems: savedStore.saved,
            visited: savedStore.visited,
            rows: board.rows,
          })
        : [],
    [
      board.boardType,
      board.rows,
      board.station.code,
      board.station.crs,
      savedStore.mounted,
      savedStore.saved,
      savedStore.trips,
      savedStore.visited,
    ],
  );

  function syncUrl(nextFilter: BoardFilter, nextQuery: string) {
    replaceUrlParams({
      bf: nextFilter !== defaultFilter ? nextFilter : null,
      bq: nextQuery.trim() || null,
    });
  }

  const activeFilter: BoardFilter =
    !isToday && (filter === "upcoming" || filter === "earlier")
      ? "all"
      : filter;

  const q = query.trim().toLowerCase();

  const matchesSearch = (r: StationBoardRow) => {
    if (!q) return true;
    return matchesSearchFields(
      q,
      [
        r.counterpartName,
        r.counterpartCode,
        r.operatorShortName,
        r.tocCode,
        r.headcode,
        r.platform,
        r.trainClass,
      ],
      { allowFuzzy: true },
    );
  };

  const counts = useMemo(() => {
    let delayed = 0;
    let short = 0;
    for (const r of board.rows) {
      if (r.isCancelled || r.isPartCancelled || (r.delayMin ?? 0) >= 5) {
        delayed += 1;
      }
      if (r.formationDelta === "short") {
        short += 1;
      }
    }
    return {
      upcoming: partition.upcoming.length,
      earlier: partition.earlier.length,
      all: board.rows.length,
      delayed,
      short,
    };
  }, [board.rows, partition]);

  const filtered = useMemo(() => {
    let base: StationBoardRow[];
    if (activeFilter === "upcoming") {
      base = partition.upcoming;
    } else if (activeFilter === "earlier") {
      base = partition.earlier;
    } else if (activeFilter === "delayed") {
      base = board.rows.filter(
        (r) => r.isCancelled || r.isPartCancelled || (r.delayMin ?? 0) >= 5,
      );
    } else if (activeFilter === "short") {
      base = board.rows.filter((r) => r.formationDelta === "short");
    } else {
      base = board.rows;
    }
    return base.filter(matchesSearch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.rows, partition, activeFilter, q]);

  const tabs: Array<{ id: BoardFilter; label: string; count: number }> = [
    ...(isToday
      ? [
          { id: "upcoming" as const, label: "Upcoming", count: counts.upcoming },
          { id: "earlier" as const, label: "Earlier", count: counts.earlier },
          { id: "all" as const, label: "All today", count: counts.all },
        ]
      : [{ id: "all" as const, label: "All services", count: counts.all }]),
    { id: "delayed", label: "Delayed", count: counts.delayed },
    { id: "short", label: "Short-formed", count: counts.short },
  ];

  const counterpartLabel =
    board.boardType === "departures" ? "Destination" : "Origin";

  const columns: SortableColumn<StationBoardRow>[] = [
    {
      key: "time",
      label: "Time",
      type: "text",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.scheduledTime ?? "",
      render: (r) => {
        const sched = formatTimeHm(r.scheduledTime);
        const actual = formatTimeHm(r.actualTime);
        const showActual =
          !r.isCancelled &&
          actual !== "-" &&
          actual !== sched &&
          (r.delayMin ?? 0) !== 0;
        return (
          <div className="whitespace-nowrap">
            <Link
              href={`/train/${encodeURIComponent(r.rid)}`}
              className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline underline-offset-2"
            >
              {sched}
            </Link>
            {showActual ? (
              <span className="ml-1.5 font-mono text-[11px] text-[var(--text-muted)]">
                ({actual})
              </span>
            ) : null}
            {r.headcode ? (
              <p className="font-mono text-[11px] text-[var(--text-muted)]">
                {r.headcode}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "counterpart",
      label: counterpartLabel,
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => r.counterpartName,
      render: (r) => (
        <div>
          {r.counterpartCode ? (
            <Link
              href={`/station/${encodeURIComponent(r.counterpartCode)}`}
              className="font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline underline-offset-2"
            >
              {r.counterpartName}
            </Link>
          ) : (
            <span className="font-medium text-[var(--text-primary)]">
              {r.counterpartName}
            </span>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <Link
              href={`/operator/${r.tocCode}`}
              className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] hover:underline"
            >
              <OperatorLogo tocCode={r.tocCode} size="xs" />
              <span>{r.operatorShortName}</span>
            </Link>
            {r.reasonText ? <span>· {r.reasonText}</span> : null}
          </div>
        </div>
      ),
    },
    {
      key: "plat",
      label: "Plat",
      type: "text",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.platform ?? "zzz",
      render: (r) => (
        <PlatformTag platform={r.platform} source={r.platformSource} />
      ),
    },
    {
      key: "formation",
      label: "Formation",
      type: "text",
      sortable: false,
      mobileRole: "detail",
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {r.trainClass ? (
            <Link
              href={`/train-class/${trainClassToSlug(r.trainClass)}`}
              className="text-xs font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline"
            >
              {r.trainClass}
            </Link>
          ) : null}
          <FormationBadge
            carriageCount={r.carriageCount}
            usualCarriages={r.usualCarriages}
            delta={r.formationDelta}
          />
          {!r.trainClass && r.carriageCount == null ? (
            <span className="text-xs text-[var(--text-muted)]">-</span>
          ) : null}
        </div>
      ),
    },
    {
      key: "history",
      label: "30d",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.uidPpmPct ?? -1,
      render: (r) =>
        r.uidPpmPct != null && r.uidEvaluatedRuns > 0 ? (
          <span
            title={`30-day UID reliability (n = ${r.uidEvaluatedRuns})`}
            className="whitespace-nowrap font-mono text-xs text-[var(--text-muted)] tabular-nums"
          >
            {r.uidPpmPct.toFixed(0)}%
            {r.uidAvgDelayMin != null ? ` · +${r.uidAvgDelayMin.toFixed(0)}m` : ""}
          </span>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">-</span>
        ),
    },
    {
      key: "status",
      label: "Status",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "badge",
      sortValue: (r) => (r.isCancelled ? 9999 : (r.delayMin ?? -999)),
      render: (r) => (
        <StatusBadge
          delayMin={r.delayMin}
          isCancelled={r.isCancelled}
          isPartCancelled={r.isPartCancelled}
          status={r.status}
        />
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {board.scheduleSource === "planned" ? (
        <p className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs text-[var(--text-muted)]">
          Scheduled timetable (live Darwin updates not active for this date).
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {tabs.map((tab) => {
            const active = tab.id === activeFilter;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  syncUrl(tab.id, query);
                }}
                aria-pressed={active}
                className={
                  active
                    ? "inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border border-[var(--rail-blue)] bg-[var(--rail-blue)] px-3 py-1.5 text-xs font-semibold text-[var(--on-rail-blue)] sm:min-h-8"
                    : "inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-8"
                }
              >
                <span>{tab.label}</span>
                <span className="tabular-nums opacity-75">({tab.count})</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              syncUrl(filter, next);
            }}
            placeholder={`Filter ${counterpartLabel.toLowerCase()}, TOC, plat...`}
            aria-label={`Filter ${board.boardType}`}
            className="min-h-10 w-full rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-3 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--rail-blue)] focus:outline-none focus:ring-1 focus:ring-[var(--rail-blue)] sm:min-h-8 sm:text-xs"
          />
        </div>
      </div>

      {quickDestinations.length > 0 || query.trim() ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {quickDestinations.map((dest) => {
            const isSelected =
              query.trim().toLowerCase() === dest.name.toLowerCase();
            return (
              <button
                key={dest.code}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  const next = isSelected ? "" : dest.name;
                  setQuery(next);
                  syncUrl(filter, next);
                }}
                className={
                  isSelected
                    ? "inline-flex min-h-8 cursor-pointer items-center rounded-[3px] border border-[var(--train-ink)] bg-[var(--train-ink)] px-2.5 font-medium text-[var(--bg-page)] sm:min-h-7"
                    : "inline-flex min-h-8 cursor-pointer items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:min-h-7"
                }
              >
                {dest.label}
              </button>
            );
          })}
          {query.trim() ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                syncUrl(filter, "");
              }}
              className="inline-flex min-h-8 cursor-pointer items-center px-2 font-medium text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--text-primary)] sm:min-h-7"
            >
              Clear filter
            </button>
          ) : null}
        </div>
      ) : null}

      <SortableTable
        caption={`${board.station.name} ${board.boardType} on ${board.selectedDate}`}
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.rid}
        persistKey={`station-board-${board.boardType}`}
        emptyMessage={
          activeFilter === "upcoming"
            ? "No more scheduled services remaining today."
            : "No matching services for this selection."
        }
        mobileDetailsLabel="Platform, train & 30d"
      />
    </div>
  );
}
