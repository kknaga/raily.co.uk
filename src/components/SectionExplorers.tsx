"use client";

import { useDeferredValue, useMemo, useState } from "react";
import type {
  FleetReliabilityRow,
  TrainSizeRow,
} from "@/lib/queries/leaderboards";
import { resolveOperator } from "@/lib/rail/operators";
import { replaceUrlParams } from "@/lib/url-state";
import { matchesSearchFields } from "@/lib/search-engine";
import { FleetReliabilityTable, TrainSizeTable } from "./LeaderboardTables";
import { TableFilterBar } from "./TableFilterBar";

function buildOperatorSelectOptions(
  items: Array<{ tocCode: string; label: string }>,
) {
  const byCode = new Map<string, string>();
  for (const item of items) {
    if (!item.tocCode || item.tocCode === "UNK") continue;
    if (!byCode.has(item.tocCode)) {
      byCode.set(item.tocCode, item.label);
    }
  }
  return [
    { value: "ALL", label: "All operators" },
    ...Array.from(byCode.entries())
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([value, label]) => ({ value, label })),
  ];
}

function matchesQuery(q: string, fields: Array<string | null | undefined>) {
  if (!q) return true;
  return matchesSearchFields(q, fields, { allowFuzzy: true });
}

export function TrainsExplorer({
  fleet,
  biggest,
  smallest,
  initialQuery = "",
  initialToc = "ALL",
  initialSizeBand = "all",
  initialDefectsOnly = false,
}: {
  fleet: FleetReliabilityRow[];
  biggest: TrainSizeRow[];
  smallest: TrainSizeRow[];
  initialQuery?: string;
  initialToc?: string;
  initialSizeBand?: "all" | "1to4" | "5to8" | "9plus";
  initialDefectsOnly?: boolean;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [toc, setToc] = useState(initialToc);
  const [sizeBand, setSizeBand] = useState<"all" | "1to4" | "5to8" | "9plus">(
    initialSizeBand,
  );
  const [defectsOnly, setDefectsOnly] = useState(initialDefectsOnly);

  function syncUrl(next: {
    q?: string;
    toc?: string;
    size?: "all" | "1to4" | "5to8" | "9plus";
    faults?: boolean;
  }) {
    const qVal = next.q !== undefined ? next.q : query;
    const tocVal = next.toc !== undefined ? next.toc : toc;
    const sizeVal = next.size !== undefined ? next.size : sizeBand;
    const faultsVal = next.faults !== undefined ? next.faults : defectsOnly;
    replaceUrlParams({
      q: qVal.trim() || null,
      toc: tocVal !== "ALL" ? tocVal : null,
      size: sizeVal !== "all" ? sizeVal : null,
      faults: faultsVal ? "1" : null,
    });
  }

  const deferredQuery = useDeferredValue(query);
  const q = deferredQuery.trim().toLowerCase();
  const operatorOptions = useMemo(() => {
    const items: Array<{ tocCode: string; label: string }> = [];
    for (const f of fleet) {
      for (const code of f.tocCodes) {
        const op = resolveOperator(code);
        items.push({ tocCode: op.code, label: op.shortName });
      }
    }
    for (const r of [...biggest, ...smallest]) {
      const op = resolveOperator(r.tocCode);
      items.push({ tocCode: op.code, label: op.shortName });
    }
    return buildOperatorSelectOptions(items);
  }, [fleet, biggest, smallest]);

  const matchCarriages = (carriages: number | null) => {
    if (sizeBand === "all") return true;
    if (carriages == null) return false;
    if (sizeBand === "1to4") return carriages >= 1 && carriages <= 4;
    if (sizeBand === "5to8") return carriages >= 5 && carriages <= 8;
    return carriages >= 9;
  };

  const filteredFleet = useMemo(() => {
    return fleet.filter((f) => {
      if (toc !== "ALL" && !f.tocCodes.includes(toc)) return false;
      const matchesBand =
        sizeBand === "all" ||
        (f.formations.length > 0
          ? f.formations.some((form) => matchCarriages(form.carriages))
          : matchCarriages(f.primaryCarriages ?? f.avgCarriages));
      if (!matchesBand) return false;
      if (defectsOnly && f.totalDefects <= 0) return false;
      return matchesQuery(q, [
        f.trainClass,
        ...f.fleetIds,
        ...f.tocCodes,
      ]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fleet, q, toc, sizeBand, defectsOnly]);

  const filterSizeRows = (rows: TrainSizeRow[]) =>
    rows.filter((r) => {
      if (toc !== "ALL" && r.tocCode !== toc) return false;
      if (!matchCarriages(r.carriageCount)) return false;
      return matchesQuery(q, [
        r.trainClass,
        r.originName,
        r.destName,
        r.operatorShortName,
        r.tocCode,
        r.headcode,
        ...r.unitNumbers,
      ]);
    });

  const filteredBiggest = useMemo(
    () => filterSizeRows(biggest),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [biggest, q, toc, sizeBand],
  );
  const filteredSmallest = useMemo(
    () => filterSizeRows(smallest),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [smallest, q, toc, sizeBand],
  );

  const hasActive = Boolean(
    q || toc !== "ALL" || sizeBand !== "all" || defectsOnly,
  );

  return (
    <div className="space-y-8">
      <TableFilterBar
        searchLabel="Search train classes, unit numbers, routes, or operators"
        searchPlaceholder="e.g. Class 800, 390, Azuma, Euston, or 800001..."
        searchValue={query}
        onSearchChange={(next) => {
          setQuery(next);
          syncUrl({ q: next });
        }}
        selectLabel="Operator"
        selectValue={toc}
        onSelectChange={(next) => {
          setToc(next);
          syncUrl({ toc: next });
        }}
        selectOptions={operatorOptions}
        pillGroups={[
          {
            label: "Formation",
            value: sizeBand,
            onChange: (v) => {
              const next = v as typeof sizeBand;
              setSizeBand(next);
              syncUrl({ size: next });
            },
            options: [
              { id: "all", label: "All sizes" },
              { id: "1to4", label: "1–4 carriages" },
              { id: "5to8", label: "5–8 carriages" },
              { id: "9plus", label: "9+ carriages" },
            ],
          },
        ]}
        toggles={[
          {
            label: "Classes with logged faults only",
            checked: defectsOnly,
            onChange: (next) => {
              setDefectsOnly(next);
              syncUrl({ faults: next });
            },
          },
        ]}
        summaryText={`Showing ${filteredFleet.length} classes · ${filteredBiggest.length} large · ${filteredSmallest.length} short services`}
        hasActiveFilters={hasActive}
        onReset={() => {
          setQuery("");
          setToc("ALL");
          setSizeBand("all");
          setDefectsOnly(false);
          syncUrl({ q: "", toc: "ALL", size: "all", faults: false });
        }}
      />

      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-serif text-lg font-semibold tracking-tight">
            Rolling Stock Class Reliability
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Live Darwin concluded services and observed Network Rail Consist
            formations. Multi-length fleets list their actual carriage
            configurations rather than an averaged length; low-sample classes
            are pinned below. Seat counts reflect full-train RAVERS / WebGemini
            consist allocations (partial records below physical class minimums
            are suppressed), and WebGemini log entries reflect unclosed
            operator defect backlogs.
          </p>
        </div>
        <FleetReliabilityTable
          caption="UK rolling stock classes ranked by runs and reliability"
          rows={filteredFleet}
          emptyMessage="No rolling stock classes matched your filters."
          persistKey="trains-fleet"
          initialLimit={30}
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-lg font-semibold tracking-tight">
          Biggest Trains (Carriages &amp; Seating Capacity)
        </h2>
        <TrainSizeTable
          caption="Biggest UK passenger trains by carriage count and seating capacity"
          rows={filteredBiggest}
          initialDirection="descending"
          emptyMessage="No services matched your train size filters."
          persistKey="trains-biggest"
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-lg font-semibold tracking-tight">
          Smallest Trains
        </h2>
        <TrainSizeTable
          caption="Smallest UK passenger trains by carriage count and seating capacity"
          rows={filteredSmallest}
          initialDirection="ascending"
          emptyMessage="No services matched your train size filters."
          persistKey="trains-smallest"
        />
      </section>
    </div>
  );
}
