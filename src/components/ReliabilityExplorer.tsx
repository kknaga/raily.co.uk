"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { formatTimeHm, trainClassToSlug } from "@/lib/format";
import type { ShortFormedServiceRow } from "@/lib/queries/board";
import type {
  DelayedServiceRow,
  JourneyDurationRow,
  OperatorLeaderboardRow,
  RouteLeaderboardRow,
  StationFrequencyRow,
} from "@/lib/queries/leaderboards";
import { replaceUrlParams } from "@/lib/url-state";
import { matchesSearchFields } from "@/lib/search-engine";
import { buildCorridorSlug } from "@/lib/saved-rail";
import { FormationBadge, StatusBadge } from "./Badges";
import { StationQuickJumpForm } from "./HomeFinderHero";
import {
  DelayedServicesTable,
  JourneyDurationTable,
  OperatorLeaderboardTable,
  RouteLeaderboardTable,
  StationFrequencyTable,
} from "./LeaderboardTables";
import { OperatorLogo } from "./OperatorLogo";
import { SortableTable, type SortableColumn } from "./SortableTable";
import type { StationOption } from "./StationCombobox";
import { TableFilterBar } from "./TableFilterBar";

export type ReliabilityTab = "routes" | "operators" | "stations" | "disruptions";
export type RouteSortMode =
  | "delays"
  | "cancellations"
  | "punctuality"
  | "delay_repay"
  | "duration";

const TABS: Array<{ id: ReliabilityTab; label: string }> = [
  { id: "routes", label: "Routes" },
  { id: "operators", label: "Operators" },
  { id: "stations", label: "Stations" },
  { id: "disruptions", label: "Disruptions" },
];

function matchesQuery(q: string, fields: Array<string | null | undefined>) {
  if (!q) return true;
  return matchesSearchFields(q, fields, { allowFuzzy: true });
}

export function ReliabilityExplorer({
  initialTab,
  initialRouteSort,
  initialQuery = "",
  initialToc = "ALL",
  initialSector = "all",
  routesDelayed,
  routesCancelled,
  routesPunctual,
  routesDelayRepay,
  longestJourneys,
  operators,
  busiestStations,
  disruptions,
  shortFormed,
}: {
  initialTab: ReliabilityTab;
  initialRouteSort: RouteSortMode;
  initialQuery?: string;
  initialToc?: string;
  initialSector?: "all" | "10" | "5";
  routesDelayed: RouteLeaderboardRow[];
  routesCancelled: RouteLeaderboardRow[];
  routesPunctual: RouteLeaderboardRow[];
  routesDelayRepay: RouteLeaderboardRow[];
  longestJourneys: JourneyDurationRow[];
  operators: OperatorLeaderboardRow[];
  busiestStations: StationFrequencyRow[];
  disruptions: DelayedServiceRow[];
  shortFormed: ShortFormedServiceRow[];
}) {
  const baseId = useId();
  const tabRefs = useRef<Record<ReliabilityTab, HTMLButtonElement | null>>({
    routes: null,
    operators: null,
    stations: null,
    disruptions: null,
  });

  const [activeTab, setActiveTab] = useState<ReliabilityTab>(initialTab);
  const [visitedTabs, setVisitedTabs] = useState<Record<ReliabilityTab, boolean>>(() => ({
    routes: initialTab === "routes",
    operators: initialTab === "operators",
    stations: initialTab === "stations",
    disruptions: initialTab === "disruptions",
  }));
  const [routeSort, setRouteSort] = useState<RouteSortMode>(initialRouteSort);
  const [routeQuery, setRouteQuery] = useState(
    initialTab === "routes" ? initialQuery : "",
  );
  const [routeToc, setRouteToc] = useState(initialToc);

  const [opQuery, setOpQuery] = useState(
    initialTab === "operators" ? initialQuery : "",
  );
  const [opSector, setOpSector] = useState<"all" | "10" | "5">(initialSector);

  const [stationQuery, setStationQuery] = useState(
    initialTab === "stations" ? initialQuery : "",
  );
  const [disruptionQuery, setDisruptionQuery] = useState(
    initialTab === "disruptions" ? initialQuery : "",
  );

  function queryForTab(
    tab: ReliabilityTab,
    overrides?: {
      routeQuery?: string;
      opQuery?: string;
      stationQuery?: string;
      disruptionQuery?: string;
    },
  ): string {
    if (tab === "routes") return overrides?.routeQuery ?? routeQuery;
    if (tab === "operators") return overrides?.opQuery ?? opQuery;
    if (tab === "stations") return overrides?.stationQuery ?? stationQuery;
    return overrides?.disruptionQuery ?? disruptionQuery;
  }

  function syncUrl(next: {
    tab?: ReliabilityTab;
    sort?: RouteSortMode;
    q?: string;
    toc?: string;
    sector?: "all" | "10" | "5";
  }) {
    const tab = next.tab ?? activeTab;
    const sort = next.sort ?? routeSort;
    const toc = next.toc ?? routeToc;
    const sector = next.sector ?? opSector;
    const q = next.q !== undefined ? next.q : queryForTab(tab);
    replaceUrlParams({
      tab: tab !== "routes" ? tab : null,
      sort: tab === "routes" && sort !== "delays" ? sort : null,
      q: q.trim() || null,
      toc: tab === "routes" && toc !== "ALL" ? toc : null,
      sector: tab === "operators" && sector !== "all" ? sector : null,
    });
  }

  function selectTab(nextTab: ReliabilityTab) {
    setActiveTab(nextTab);
    setVisitedTabs((prev) => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));
    syncUrl({ tab: nextTab, q: queryForTab(nextTab) });
  }

  function handleTabKeyDown(
    e: KeyboardEvent<HTMLButtonElement>,
    current: ReliabilityTab,
  ) {
    const idx = TABS.findIndex((t) => t.id === current);
    if (idx < 0) return;
    let nextIdx = -1;
    if (e.key === "ArrowRight") {
      nextIdx = (idx + 1) % TABS.length;
    } else if (e.key === "ArrowLeft") {
      nextIdx = (idx - 1 + TABS.length) % TABS.length;
    }
    if (nextIdx >= 0) {
      e.preventDefault();
      const nextTab = TABS[nextIdx].id;
      selectTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  }

  const operatorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of operators) {
      map.set(o.tocCode, o.shortName);
    }
    return [
      { value: "ALL", label: "All operators" },
      ...Array.from(map.entries())
        .sort((a, b) => a[1].localeCompare(b[1]))
        .map(([value, label]) => ({ value, label })),
    ];
  }, [operators]);

  const activeRoutes = useMemo(() => {
    if (routeSort === "cancellations") return routesCancelled;
    if (routeSort === "punctuality") return routesPunctual;
    if (routeSort === "delay_repay") return routesDelayRepay;
    return routesDelayed;
  }, [routeSort, routesDelayed, routesCancelled, routesPunctual, routesDelayRepay]);

  const rq = routeQuery.trim().toLowerCase();
  const filteredRoutes = useMemo(
    () =>
      activeRoutes.filter((r) => {
        if (routeToc !== "ALL" && r.tocCode !== routeToc) return false;
        return matchesQuery(rq, [
          r.originName,
          r.destName,
          r.originCrs,
          r.destCrs,
          r.operatorName,
          r.operatorShortName,
          r.tocCode,
        ]);
      }),
    [activeRoutes, rq, routeToc],
  );

  const filteredDurations = useMemo(
    () =>
      longestJourneys.filter((r) => {
        if (routeToc !== "ALL" && r.tocCode !== routeToc) return false;
        return matchesQuery(rq, [
          r.originName,
          r.destName,
          r.originCrs,
          r.destCrs,
          r.operatorShortName,
          r.tocCode,
        ]);
      }),
    [longestJourneys, rq, routeToc],
  );

  const oq = opQuery.trim().toLowerCase();
  const filteredOperators = useMemo(
    () =>
      operators.filter((o) => {
        if (opSector !== "all" && String(o.ppmThresholdMin) !== opSector) {
          return false;
        }
        return matchesQuery(oq, [o.name, o.shortName, o.tocCode]);
      }),
    [operators, oq, opSector],
  );

  const sq = stationQuery.trim().toLowerCase();
  const filteredStations = useMemo(
    () =>
      busiestStations.filter((s) =>
        matchesQuery(sq, [s.stationName, s.crs, s.tiploc]),
      ),
    [busiestStations, sq],
  );

  const dq = disruptionQuery.trim().toLowerCase();
  const filteredDisruptions = useMemo(
    () =>
      disruptions.filter((d) =>
        matchesQuery(dq, [
          d.originName,
          d.destName,
          d.headcode,
          d.operatorShortName,
          d.trainClass,
          d.reasonText,
        ]),
      ),
    [disruptions, dq],
  );

  const filteredShortFormed = useMemo(
    () =>
      shortFormed.filter((s) =>
        matchesQuery(dq, [
          s.originName,
          s.destName,
          s.headcode,
          s.operatorShortName,
          s.trainClass,
        ]),
      ),
    [shortFormed, dq],
  );

  const popularStations: StationOption[] = useMemo(
    () =>
      busiestStations.slice(0, 6).map((s) => ({
        code: s.crs ?? s.tiploc,
        name: s.stationName,
        crs: s.crs,
      })),
    [busiestStations],
  );

  const shortColumns: SortableColumn<ShortFormedServiceRow>[] = [
    {
      key: "time",
      label: "Departure",
      type: "text",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => `${r.serviceDate} ${r.scheduledDeparture ?? ""}`,
      render: (r) => (
        <div>
          <Link
            href={`/train/${encodeURIComponent(r.rid)}`}
            className="font-mono text-xs font-semibold text-[var(--text-primary)] underline-offset-2 hover:underline"
          >
            {formatTimeHm(r.scheduledDeparture)}
          </Link>
          <p className="text-xs text-[var(--text-muted)]">
            {r.serviceDate}
            {r.headcode ? ` · ${r.headcode}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "route",
      label: "Service",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => `${r.originName} ${r.destName}`,
      render: (r) => (
        <div>
          {r.routeSlug ? (
            <Link
              href={
                r.originName && r.destName && r.originName !== r.destName
                  ? `/crowding/${buildCorridorSlug(r.originName, r.destName)}?tab=reliability`
                  : `/route/${r.routeSlug}`
              }
              className="font-medium text-[var(--text-primary)] hover:underline"
            >
              {r.originName} → {r.destName}
            </Link>
          ) : (
            <span className="font-medium text-[var(--text-primary)]">
              {r.originName} → {r.destName}
            </span>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <Link
              href={`/operator/${r.tocCode}`}
              className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)]"
            >
              <OperatorLogo tocCode={r.tocCode} size="xs" />
              <span>{r.operatorShortName}</span>
            </Link>
            {r.trainClass ? (
              <>
                <span>·</span>
                <Link
                  href={`/train-class/${trainClassToSlug(r.trainClass)}`}
                  className="hover:underline"
                >
                  {r.trainClass}
                </Link>
              </>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: "formation",
      label: "Formation",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.usualCarriages - r.carriageCount,
      render: (r) => (
        <div className="flex flex-col items-end gap-0.5">
          <FormationBadge
            carriageCount={r.carriageCount}
            usualCarriages={r.usualCarriages}
            delta="short"
          />
          {r.totalSeats ? (
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {r.totalSeats} seats
            </span>
          ) : null}
        </div>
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
          status={r.status}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Reliability sections"
        className="flex gap-6 overflow-x-auto border-b border-[var(--border-subtle)]"
      >
        {TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, tab.id)}
              className={`relative -mb-px shrink-0 whitespace-nowrap border-b-2 py-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] ${
                selected
                  ? "border-[var(--train-ink)] font-semibold text-[var(--text-primary)]"
                  : "border-transparent font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Lazily mount each tab panel once visited and preserve it across tab switches */}
      {visitedTabs.routes ? (
        <div
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-routes`}
          hidden={activeTab !== "routes"}
          className={activeTab === "routes" ? undefined : "hidden"}
        >
          <div className="space-y-6">
            <TableFilterBar
              searchLabel="Filter routes"
              searchPlaceholder="Station, CRS, or operator..."
              searchValue={routeQuery}
              onSearchChange={(next) => {
                setRouteQuery(next);
                syncUrl({ tab: "routes", q: next });
              }}
              selectLabel="Operator"
              selectValue={routeToc}
              onSelectChange={(next) => {
                setRouteToc(next);
                syncUrl({ tab: "routes", toc: next });
              }}
              selectOptions={operatorOptions}
              pillGroups={[
                {
                  label: "Ranking",
                  value: routeSort,
                  onChange: (v) => {
                    const next = v as RouteSortMode;
                    setRouteSort(next);
                    syncUrl({ tab: "routes", sort: next });
                  },
                  options: [
                    { id: "delays", label: "Most delayed" },
                    { id: "cancellations", label: "Cancel rate" },
                    { id: "punctuality", label: "Punctual" },
                    { id: "delay_repay", label: "Delay Repay" },
                    { id: "duration", label: "Longest" },
                  ],
                },
              ]}
              summaryText={
                routeSort === "duration"
                  ? `${filteredDurations.length} routes`
                  : `${filteredRoutes.length} routes`
              }
              hasActiveFilters={Boolean(rq || routeToc !== "ALL")}
              onReset={() => {
                setRouteQuery("");
                setRouteToc("ALL");
                syncUrl({ tab: "routes", q: "", toc: "ALL" });
              }}
            />

            {routeSort === "duration" ? (
              <JourneyDurationTable
                caption="Direct UK rail journeys by duration"
                rows={filteredDurations}
                initialDirection="descending"
                emptyMessage="No routes matched this filter."
              />
            ) : (
              <RouteLeaderboardTable
                caption="UK rail route performance"
                rows={filteredRoutes}
                mode={routeSort}
                emptyMessage="No routes matched this filter."
              />
            )}
          </div>
        </div>
      ) : null}

      {visitedTabs.operators ? (
        <div
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-operators`}
          hidden={activeTab !== "operators"}
          className={activeTab === "operators" ? undefined : "hidden"}
        >
          <div className="space-y-6">
            <TableFilterBar
              searchLabel="Filter operators"
              searchPlaceholder="Operator name or TOC code..."
              searchValue={opQuery}
              onSearchChange={(next) => {
                setOpQuery(next);
                syncUrl({ tab: "operators", q: next });
              }}
              pillGroups={[
                {
                  label: "PPM threshold",
                  value: opSector,
                  onChange: (v) => {
                    const next = v as typeof opSector;
                    setOpSector(next);
                    syncUrl({ tab: "operators", sector: next });
                  },
                  options: [
                    { id: "all", label: "All" },
                    { id: "10", label: "Long-distance (<10m)" },
                    { id: "5", label: "Regional & LSE (<5m)" },
                  ],
                },
              ]}
              summaryText={`${filteredOperators.length} operators`}
              hasActiveFilters={Boolean(oq || opSector !== "all")}
              onReset={() => {
                setOpQuery("");
                setOpSector("all");
                syncUrl({ tab: "operators", q: "", sector: "all" });
              }}
            />

            <OperatorLeaderboardTable
              caption="UK train operating companies by PPM punctuality"
              rows={filteredOperators}
              initialSortKey="ppm"
              emptyMessage="No operators matched this filter."
            />
          </div>
        </div>
      ) : null}

      {visitedTabs.stations ? (
        <div
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-stations`}
          hidden={activeTab !== "stations"}
          className={activeTab === "stations" ? undefined : "hidden"}
        >
          <div className="space-y-6">
            <StationQuickJumpForm
              variant="compact"
              initialQuery={stationQuery}
              popularStations={popularStations}
              heading="Open any station board"
              subtitle=""
            />

            <TableFilterBar
              searchLabel="Filter busiest stations"
              searchPlaceholder="Station name or CRS..."
              searchValue={stationQuery}
              onSearchChange={(next) => {
                setStationQuery(next);
                syncUrl({ tab: "stations", q: next });
              }}
              summaryText={`${filteredStations.length} stations`}
              hasActiveFilters={Boolean(sq)}
              onReset={() => {
                setStationQuery("");
                syncUrl({ tab: "stations", q: "" });
              }}
            />

            <StationFrequencyTable
              caption="UK railway stations ranked by daily calling trains"
              rows={filteredStations}
              emptyMessage="No stations matched this filter."
            />
          </div>
        </div>
      ) : null}

      {visitedTabs.disruptions ? (
        <div
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-disruptions`}
          hidden={activeTab !== "disruptions"}
          className={activeTab === "disruptions" ? undefined : "hidden"}
        >
          <div className="space-y-8">
            <TableFilterBar
              searchLabel="Filter disrupted or short-formed services"
              searchPlaceholder="Station, headcode, operator, or cause..."
              searchValue={disruptionQuery}
              onSearchChange={(next) => {
                setDisruptionQuery(next);
                syncUrl({ tab: "disruptions", q: next });
              }}
              summaryText={`${filteredDisruptions.length} delayed · ${filteredShortFormed.length} short-formed`}
              hasActiveFilters={Boolean(dq)}
              onReset={() => {
                setDisruptionQuery("");
                syncUrl({ tab: "disruptions", q: "" });
              }}
            />

            <section className="space-y-4">
              <h2 className="font-serif text-lg font-semibold tracking-tight">
                Short-Formed Services
              </h2>
              <SortableTable
                caption="Services running with fewer carriages than their 30-day UID median"
                rows={filteredShortFormed}
                columns={shortColumns}
                rowKey={(r) => r.rid}
                emptyMessage="No short-formed services matched this filter."
                persistKey="short-formed"
              />
            </section>

            <section className="space-y-4">
              <h2 className="font-serif text-lg font-semibold tracking-tight">
                Severe Delays &amp; Cancellations
              </h2>
              <DelayedServicesTable
                caption="Recent services delayed 15+ minutes or cancelled"
                rows={filteredDisruptions}
                emptyMessage="No delayed services matched this filter."
              />
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}
