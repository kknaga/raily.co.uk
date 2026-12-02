"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import type {
  DelayedServiceRow,
  FleetReliabilityRow,
  JourneyDurationRow,
  LiveLoadingRow,
  OperatorLeaderboardRow,
  RouteLeaderboardRow,
  StationFrequencyRow,
  TrainSizeRow,
} from "@/lib/queries/leaderboards";
import { resolveOperator, type RailOperator } from "@/lib/rail/operators";
import {
  DelayedServicesTable,
  FleetReliabilityTable,
  JourneyDurationTable,
  LiveLoadingTable,
  OperatorLeaderboardTable,
  RouteLeaderboardTable,
  StationFrequencyTable,
  TrainSizeTable,
} from "./LeaderboardTables";
import { OperatorLogo } from "./OperatorLogo";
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
  return fields.some((f) => (f ? f.toLowerCase().includes(q) : false));
}

export function DelaysExplorer({
  routes,
  services,
  midSlot,
}: {
  routes: RouteLeaderboardRow[];
  services: DelayedServiceRow[];
  midSlot?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [toc, setToc] = useState("ALL");
  const [minDelay, setMinDelay] = useState<"all" | "15" | "30" | "60">("all");
  const [drOnly, setDrOnly] = useState(false);

  const q = query.trim().toLowerCase();
  const operatorOptions = useMemo(
    () =>
      buildOperatorSelectOptions([
        ...routes.map((r) => ({
          tocCode: r.tocCode,
          label: r.operatorShortName,
        })),
        ...services.map((s) => ({
          tocCode: s.tocCode,
          label: s.operatorShortName,
        })),
      ]),
    [routes, services],
  );

  const filteredRoutes = useMemo(() => {
    return routes.filter((r) => {
      if (toc !== "ALL" && r.tocCode !== toc) return false;
      if (drOnly && r.drEligibleRuns <= 0) return false;
      if (minDelay === "15" && r.dr15Runs <= 0 && r.maxDelayMin < 15) {
        return false;
      }
      if (minDelay === "30" && r.dr30Runs <= 0 && r.maxDelayMin < 30) {
        return false;
      }
      if (minDelay === "60" && r.dr60Runs <= 0 && r.maxDelayMin < 60) {
        return false;
      }
      return matchesQuery(q, [
        r.originName,
        r.destName,
        r.originCrs,
        r.destCrs,
        r.operatorName,
        r.operatorShortName,
        r.tocCode,
      ]);
    });
  }, [routes, q, toc, minDelay, drOnly]);

  const filteredServices = useMemo(() => {
    const threshold =
      minDelay === "60" ? 60 : minDelay === "30" ? 30 : minDelay === "15" ? 15 : 0;
    return services.filter((s) => {
      if (toc !== "ALL" && s.tocCode !== toc) return false;
      if (drOnly && !s.delayRepayEligible) return false;
      if (threshold > 0 && !s.isCancelled && s.delayMin < threshold) {
        return false;
      }
      return matchesQuery(q, [
        s.originName,
        s.destName,
        s.headcode,
        s.operatorShortName,
        s.tocCode,
        s.trainClass,
        s.reasonText,
      ]);
    });
  }, [services, q, toc, minDelay, drOnly]);

  const hasActive = Boolean(q || toc !== "ALL" || minDelay !== "all" || drOnly);

  return (
    <div className="space-y-8">
      <TableFilterBar
        searchLabel="Search delayed routes, stations, headcodes, or causes"
        searchPlaceholder="e.g. Paddington, PAD, 1A23, Avanti, or signalling..."
        searchValue={query}
        onSearchChange={setQuery}
        selectLabel="Operator"
        selectValue={toc}
        onSelectChange={setToc}
        selectOptions={operatorOptions}
        pillGroups={[
          {
            label: "Severity",
            value: minDelay,
            onChange: (v) => setMinDelay(v as typeof minDelay),
            options: [
              { id: "all", label: "All delays" },
              { id: "15", label: "15m+" },
              { id: "30", label: "30m+" },
              { id: "60", label: "60m+" },
            ],
          },
        ]}
        toggles={[
          {
            label: "Delay Repay eligible only",
            checked: drOnly,
            onChange: setDrOnly,
          },
        ]}
        summaryText={`Showing ${filteredRoutes.length} routes · ${filteredServices.length} services`}
        hasActiveFilters={hasActive}
        onReset={() => {
          setQuery("");
          setToc("ALL");
          setMinDelay("all");
          setDrOnly(false);
        }}
      />

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Most Delayed Routes
        </h2>
        <RouteLeaderboardTable
          caption="Most delayed UK rail routes"
          rows={filteredRoutes}
          mode="delays"
          emptyMessage="No delayed routes matched your filters."
        />
      </section>

      {midSlot}

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Highest Single-Service Delays
        </h2>
        <DelayedServicesTable
          caption="Most delayed individual UK train services"
          rows={filteredServices}
          emptyMessage="No delayed services matched your filters."
        />
      </section>
    </div>
  );
}

export function CancellationsExplorer({
  operators,
  routes,
}: {
  operators: OperatorLeaderboardRow[];
  routes: RouteLeaderboardRow[];
}) {
  const [query, setQuery] = useState("");
  const [toc, setToc] = useState("ALL");
  const [rateBand, setRateBand] = useState<"all" | "5" | "10" | "part">("all");

  const q = query.trim().toLowerCase();
  const operatorOptions = useMemo(
    () =>
      buildOperatorSelectOptions([
        ...operators.map((o) => ({ tocCode: o.tocCode, label: o.name })),
        ...routes.map((r) => ({
          tocCode: r.tocCode,
          label: r.operatorShortName,
        })),
      ]),
    [operators, routes],
  );

  const filteredOperators = useMemo(() => {
    return operators.filter((o) => {
      if (toc !== "ALL" && o.tocCode !== toc) return false;
      if (rateBand === "5" && o.cancelRatePct < 5) return false;
      if (rateBand === "10" && o.cancelRatePct < 10) return false;
      if (rateBand === "part" && o.partCancelledRuns <= 0) return false;
      return matchesQuery(q, [o.name, o.shortName, o.tocCode]);
    });
  }, [operators, q, toc, rateBand]);

  const filteredRoutes = useMemo(() => {
    return routes.filter((r) => {
      if (toc !== "ALL" && r.tocCode !== toc) return false;
      if (rateBand === "5" && r.cancelRatePct < 5) return false;
      if (rateBand === "10" && r.cancelRatePct < 10) return false;
      if (rateBand === "part" && r.partCancelledRuns <= 0) return false;
      return matchesQuery(q, [
        r.originName,
        r.destName,
        r.originCrs,
        r.destCrs,
        r.operatorName,
        r.operatorShortName,
        r.tocCode,
      ]);
    });
  }, [routes, q, toc, rateBand]);

  const hasActive = Boolean(q || toc !== "ALL" || rateBand !== "all");

  return (
    <div className="space-y-8">
      <TableFilterBar
        searchLabel="Filter cancelled routes or operators"
        searchPlaceholder="e.g. Northern, Manchester, MAN, or Euston..."
        searchValue={query}
        onSearchChange={setQuery}
        selectLabel="Operator"
        selectValue={toc}
        onSelectChange={setToc}
        selectOptions={operatorOptions}
        pillGroups={[
          {
            label: "Cancellation threshold",
            value: rateBand,
            onChange: (v) => setRateBand(v as typeof rateBand),
            options: [
              { id: "all", label: "All" },
              { id: "5", label: "5%+ cancelled" },
              { id: "10", label: "10%+ cancelled" },
              { id: "part", label: "Has part-cancels" },
            ],
          },
        ]}
        summaryText={`Showing ${filteredOperators.length} operators · ${filteredRoutes.length} routes`}
        hasActiveFilters={hasActive}
        onReset={() => {
          setQuery("");
          setToc("ALL");
          setRateBand("all");
        }}
      />

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Operators by Cancellation Rate
        </h2>
        <OperatorLeaderboardTable
          caption="Train operating companies ranked by cancellation rate"
          rows={filteredOperators}
          initialSortKey="cancelled"
          emptyMessage="No operators matched your cancellation filters."
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Routes by Cancellation Rate
        </h2>
        <RouteLeaderboardTable
          caption="UK rail routes ranked by cancellation rate"
          rows={filteredRoutes}
          mode="cancellations"
          emptyMessage="No routes matched your cancellation filters."
        />
      </section>
    </div>
  );
}

export function DelayRepayExplorer({
  routes,
  operators,
}: {
  routes: RouteLeaderboardRow[];
  operators: OperatorLeaderboardRow[];
}) {
  const [query, setQuery] = useState("");
  const [toc, setToc] = useState("ALL");
  const [scheme, setScheme] = useState<"all" | "15" | "30" | "60">("all");

  const q = query.trim().toLowerCase();
  const operatorOptions = useMemo(
    () =>
      buildOperatorSelectOptions([
        ...operators.map((o) => ({ tocCode: o.tocCode, label: o.name })),
        ...routes.map((r) => ({
          tocCode: r.tocCode,
          label: r.operatorShortName,
        })),
      ]),
    [operators, routes],
  );

  const filteredRoutes = useMemo(() => {
    return routes.filter((r) => {
      if (toc !== "ALL" && r.tocCode !== toc) return false;
      if (scheme !== "all" && String(r.delayRepayThresholdMin) !== scheme) {
        return false;
      }
      return matchesQuery(q, [
        r.originName,
        r.destName,
        r.originCrs,
        r.destCrs,
        r.operatorName,
        r.operatorShortName,
        r.tocCode,
      ]);
    });
  }, [routes, q, toc, scheme]);

  const filteredOperators = useMemo(() => {
    return operators.filter((o) => {
      if (toc !== "ALL" && o.tocCode !== toc) return false;
      if (scheme !== "all" && String(o.delayRepayMin) !== scheme) return false;
      return matchesQuery(q, [o.name, o.shortName, o.tocCode]);
    });
  }, [operators, q, toc, scheme]);

  const hasActive = Boolean(q || toc !== "ALL" || scheme !== "all");

  return (
    <div className="space-y-8">
      <TableFilterBar
        searchLabel="Filter claimable routes or operators"
        searchPlaceholder="e.g. LNER, Avanti, London Euston, or EUS..."
        searchValue={query}
        onSearchChange={setQuery}
        selectLabel="Operator"
        selectValue={toc}
        onSelectChange={setToc}
        selectOptions={operatorOptions}
        pillGroups={[
          {
            label: "Operator scheme",
            value: scheme,
            onChange: (v) => setScheme(v as typeof scheme),
            options: [
              { id: "all", label: "All schemes" },
              { id: "15", label: "DR15 (15m+)" },
              { id: "30", label: "DR30 (30m+)" },
              { id: "60", label: "DR60 (60m+)" },
            ],
          },
        ]}
        summaryText={`Showing ${filteredRoutes.length} routes · ${filteredOperators.length} operators`}
        hasActiveFilters={hasActive}
        onReset={() => {
          setQuery("");
          setToc("ALL");
          setScheme("all");
        }}
      />

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Routes by Delay Repay Eligible Services
        </h2>
        <RouteLeaderboardTable
          caption="Routes ranked by Delay Repay eligible services"
          rows={filteredRoutes}
          mode="delay_repay"
          emptyMessage="No routes matched your Delay Repay filters."
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Operators by Eligible Claims
        </h2>
        <OperatorLeaderboardTable
          caption="Operators ranked by Delay Repay eligible runs"
          rows={filteredOperators}
          initialSortKey="drEligible"
          emptyMessage="No operators matched your Delay Repay filters."
        />
      </section>
    </div>
  );
}

export function OperatorsExplorer({
  operators,
  directory,
}: {
  operators: OperatorLeaderboardRow[];
  directory: RailOperator[];
}) {
  const [query, setQuery] = useState("");
  const [scheme, setScheme] = useState<"all" | "15" | "30" | "60">("all");
  const [sector, setSector] = useState<"all" | "10" | "5">("all");

  const q = query.trim().toLowerCase();

  const filteredOperators = useMemo(() => {
    return operators.filter((o) => {
      if (scheme !== "all" && String(o.delayRepayMin) !== scheme) return false;
      if (sector !== "all" && String(o.ppmThresholdMin) !== sector) {
        return false;
      }
      return matchesQuery(q, [o.name, o.shortName, o.tocCode]);
    });
  }, [operators, q, scheme, sector]);

  const filteredDirectory = useMemo(() => {
    return directory.filter((op) => {
      if (scheme !== "all" && String(op.delayRepayMin) !== scheme) return false;
      if (sector !== "all" && String(op.ppmThresholdMin) !== sector) {
        return false;
      }
      return matchesQuery(q, [op.name, op.shortName, op.code]);
    });
  }, [directory, q, scheme, sector]);

  const hasActive = Boolean(q || scheme !== "all" || sector !== "all");

  return (
    <div className="space-y-8">
      <TableFilterBar
        searchLabel="Search train operators"
        searchPlaceholder="e.g. Great Western, LNER, SWR, or VT..."
        searchValue={query}
        onSearchChange={setQuery}
        pillGroups={[
          {
            label: "Delay Repay",
            value: scheme,
            onChange: (v) => setScheme(v as typeof scheme),
            options: [
              { id: "all", label: "All" },
              { id: "15", label: "15+ min" },
              { id: "30", label: "30+ min" },
              { id: "60", label: "60+ min" },
            ],
          },
          {
            label: "PPM target",
            value: sector,
            onChange: (v) => setSector(v as typeof sector),
            options: [
              { id: "all", label: "All sectors" },
              { id: "10", label: "Long-distance (<10m)" },
              { id: "5", label: "Regional & LSE (<5m)" },
            ],
          },
        ]}
        summaryText={`Showing ${filteredOperators.length} scorecard rows · ${filteredDirectory.length} claim links`}
        hasActiveFilters={hasActive}
        onReset={() => {
          setQuery("");
          setScheme("all");
          setSector("all");
        }}
      />

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Live Operator Performance Scorecard
        </h2>
        <OperatorLeaderboardTable
          caption="UK train operating companies ranked by Public Performance Measure"
          rows={filteredOperators}
          initialSortKey="ppm"
          emptyMessage="No train operators matched your filters."
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          UK Operator Delay Repay Directory
        </h2>
        {filteredDirectory.length === 0 ? (
          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-10 text-center text-sm text-[var(--text-muted)]">
            No operators matched your filters.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredDirectory.map((op) => (
              <div
                key={op.code}
                className="flex items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <OperatorLogo tocCode={op.code} size="sm" />
                  <div className="min-w-0">
                    <Link
                      href={`/operator/${op.code}`}
                      className="block truncate text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline"
                    >
                      {op.name}
                    </Link>
                    <p className="text-xs text-[var(--text-muted)]">
                      {op.compensationScheme} from {op.delayRepayMin} min
                    </p>
                  </div>
                </div>
                <a
                  href={op.claimUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 rounded-[2px] border border-[var(--border-control)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--rail-blue)] hover:text-[var(--rail-blue)]"
                >
                  Claim
                </a>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function JourneysExplorer({
  longest,
  shortest,
}: {
  longest: JourneyDurationRow[];
  shortest: JourneyDurationRow[];
}) {
  const [query, setQuery] = useState("");
  const [toc, setToc] = useState("ALL");
  const [band, setBand] = useState<"all" | "under30" | "30to120" | "120to240" | "240plus">("all");

  const q = query.trim().toLowerCase();
  const operatorOptions = useMemo(
    () =>
      buildOperatorSelectOptions([
        ...longest.map((r) => ({
          tocCode: r.tocCode,
          label: r.operatorShortName,
        })),
        ...shortest.map((r) => ({
          tocCode: r.tocCode,
          label: r.operatorShortName,
        })),
      ]),
    [longest, shortest],
  );

  const filterList = (list: JourneyDurationRow[]) =>
    list.filter((r) => {
      if (toc !== "ALL" && r.tocCode !== toc) return false;
      if (band === "under30" && r.avgDurationMin >= 30) return false;
      if (
        band === "30to120" &&
        (r.avgDurationMin < 30 || r.avgDurationMin >= 120)
      ) {
        return false;
      }
      if (
        band === "120to240" &&
        (r.avgDurationMin < 120 || r.avgDurationMin >= 240)
      ) {
        return false;
      }
      if (band === "240plus" && r.avgDurationMin < 240) return false;
      return matchesQuery(q, [
        r.originName,
        r.destName,
        r.originCrs,
        r.destCrs,
        r.operatorShortName,
        r.tocCode,
      ]);
    });

  const filteredLongest = useMemo(
    () => filterList(longest),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [longest, q, toc, band],
  );
  const filteredShortest = useMemo(
    () => filterList(shortest),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shortest, q, toc, band],
  );

  const hasActive = Boolean(q || toc !== "ALL" || band !== "all");

  return (
    <div className="space-y-8">
      <TableFilterBar
        searchLabel="Filter journey leaderboards by station, CRS, or operator"
        searchPlaceholder="e.g. Aberdeen, Penzance, EDB, or CrossCountry..."
        searchValue={query}
        onSearchChange={setQuery}
        selectLabel="Operator"
        selectValue={toc}
        onSelectChange={setToc}
        selectOptions={operatorOptions}
        pillGroups={[
          {
            label: "Duration",
            value: band,
            onChange: (v) => setBand(v as typeof band),
            options: [
              { id: "all", label: "All durations" },
              { id: "under30", label: "Under 30m" },
              { id: "30to120", label: "30m–2h" },
              { id: "120to240", label: "2h–4h" },
              { id: "240plus", label: "4h+" },
            ],
          },
        ]}
        summaryText={`Showing ${filteredLongest.length} longest · ${filteredShortest.length} shortest routes`}
        hasActiveFilters={hasActive}
        onReset={() => {
          setQuery("");
          setToc("ALL");
          setBand("all");
        }}
      />

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Longest Direct Rail Journeys
        </h2>
        <JourneyDurationTable
          caption="Longest UK rail journeys by duration"
          rows={filteredLongest}
          initialDirection="descending"
          emptyMessage="No longest journey routes matched your filters."
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Shortest Direct Rail Journeys
        </h2>
        <JourneyDurationTable
          caption="Shortest UK rail journeys by duration"
          rows={filteredShortest}
          initialDirection="ascending"
          emptyMessage="No shortest journey routes matched your filters."
        />
      </section>
    </div>
  );
}

export function TrainsExplorer({
  fleet,
  biggest,
  smallest,
}: {
  fleet: FleetReliabilityRow[];
  biggest: TrainSizeRow[];
  smallest: TrainSizeRow[];
}) {
  const [query, setQuery] = useState("");
  const [toc, setToc] = useState("ALL");
  const [sizeBand, setSizeBand] = useState<"all" | "1to4" | "5to8" | "9plus">(
    "all",
  );
  const [defectsOnly, setDefectsOnly] = useState(false);

  const q = query.trim().toLowerCase();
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
        onSearchChange={setQuery}
        selectLabel="Operator"
        selectValue={toc}
        onSelectChange={setToc}
        selectOptions={operatorOptions}
        pillGroups={[
          {
            label: "Formation",
            value: sizeBand,
            onChange: (v) => setSizeBand(v as typeof sizeBand),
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
            onChange: setDefectsOnly,
          },
        ]}
        summaryText={`Showing ${filteredFleet.length} classes · ${filteredBiggest.length} large · ${filteredSmallest.length} short services`}
        hasActiveFilters={hasActive}
        onReset={() => {
          setQuery("");
          setToc("ALL");
          setSizeBand("all");
          setDefectsOnly(false);
        }}
      />

      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-serif text-xl font-semibold tracking-tight">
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
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Biggest Trains (Carriages &amp; Seating Capacity)
        </h2>
        <TrainSizeTable
          caption="Biggest UK passenger trains by carriage count and seating capacity"
          rows={filteredBiggest}
          initialDirection="descending"
          emptyMessage="No services matched your train size filters."
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Smallest Trains
        </h2>
        <TrainSizeTable
          caption="Smallest UK passenger trains by carriage count and seating capacity"
          rows={filteredSmallest}
          initialDirection="ascending"
          emptyMessage="No services matched your train size filters."
        />
      </section>
    </div>
  );
}

export function CrowdingExplorer({
  rows,
  loadingOperators,
}: {
  rows: LiveLoadingRow[];
  loadingOperators: RailOperator[];
}) {
  const [query, setQuery] = useState("");
  const [toc, setToc] = useState("ALL");
  const [band, setBand] = useState<"all" | "quiet" | "busy" | "veryBusy">("all");

  const q = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (toc !== "ALL" && r.tocCode !== toc) return false;
      if (band === "quiet" && r.liveLoadingPct >= 60) return false;
      if (band === "busy" && r.liveLoadingPct < 60) return false;
      if (band === "veryBusy" && r.liveLoadingPct < 85) return false;
      return matchesQuery(q, [
        r.originName,
        r.destName,
        r.operatorName,
        r.operatorShortName,
        r.tocCode,
        r.liveLoadingLocation,
        r.trainClass,
        r.headcode,
      ]);
    });
  }, [rows, q, toc, band]);

  const hasActive = Boolean(q || toc !== "ALL" || band !== "all");
  const selectedOperatorLabel =
    toc === "ALL"
      ? undefined
      : (loadingOperators.find((op) => op.code === toc)?.shortName ?? toc);

  return (
    <div className="space-y-6">
      <TableFilterBar
        searchLabel="Search live crowded trains by route, station, or headcode"
        searchPlaceholder="e.g. Brighton, Victoria, Thameslink, or 1W24..."
        searchValue={query}
        onSearchChange={setQuery}
        extraActiveCount={toc !== "ALL" ? 1 : 0}
        extraActiveLabel={selectedOperatorLabel}
        extraFilters={
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-[var(--text-muted)]">
              Publishing operator:
            </span>
            <button
              type="button"
              onClick={() => setToc("ALL")}
              aria-pressed={toc === "ALL"}
              className={
                toc === "ALL"
                  ? "inline-flex min-h-9 items-center rounded-[3px] border border-[var(--rail-blue)] bg-[var(--rail-blue)] px-3 py-1 font-semibold text-[var(--on-rail-blue)] sm:min-h-8"
                  : "inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-1 font-medium text-[var(--text-muted)] hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-8"
              }
            >
              All ({rows.length})
            </button>
            {loadingOperators.map((op) => {
              const active = toc === op.code;
              return (
                <button
                  key={op.code}
                  type="button"
                  onClick={() => setToc(op.code)}
                  aria-pressed={active}
                  className={
                    active
                      ? "inline-flex min-h-9 items-center gap-1.5 rounded-[3px] border border-[var(--rail-blue)] bg-[var(--rail-blue)] py-0.5 pl-1.5 pr-2.5 font-semibold text-[var(--on-rail-blue)] sm:min-h-8"
                      : "inline-flex min-h-9 items-center gap-1.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] py-0.5 pl-1.5 pr-2.5 text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-8"
                  }
                >
                  <OperatorLogo tocCode={op.code} size="xs" />
                  <span>{op.shortName}</span>
                </button>
              );
            })}
          </div>
        }
        pillGroups={[
          {
            label: "Crowding level",
            value: band,
            onChange: (v) => setBand(v as typeof band),
            options: [
              { id: "all", label: "All levels" },
              { id: "quiet", label: "Quiet (<60%)" },
              { id: "busy", label: "Busy (60%+)" },
              { id: "veryBusy", label: "Very busy (85%+)" },
            ],
          },
        ]}
        summaryText={`Showing ${filtered.length} of ${rows.length} services`}
        hasActiveFilters={hasActive}
        onReset={() => {
          setQuery("");
          setToc("ALL");
          setBand("all");
        }}
      />

      <LiveLoadingTable
        caption="Live passenger loading percentages"
        rows={filtered}
        emptyMessage={
          rows.length === 0
            ? "No trains are currently reporting live carriage crowding."
            : "No live loading services matched your filters."
        }
      />
    </div>
  );
}

export function StationsExplorer({
  busiest,
  quietest,
  initialQuery = "",
}: {
  busiest: StationFrequencyRow[];
  quietest: StationFrequencyRow[];
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [band, setBand] = useState<"all" | "100plus" | "500plus" | "delayed">(
    "all",
  );

  const q = query.trim().toLowerCase();

  const filterList = (list: StationFrequencyRow[]) =>
    list.filter((s) => {
      if (band === "100plus" && s.avgCallsPerDay < 100) return false;
      if (band === "500plus" && s.avgCallsPerDay < 500) return false;
      if (band === "delayed" && s.avgDelayMin < 5) return false;
      return matchesQuery(q, [s.stationName, s.crs, s.tiploc]);
    });

  const filteredBusiest = useMemo(
    () => filterList(busiest),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busiest, q, band],
  );
  const filteredQuietest = useMemo(
    () => filterList(quietest),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quietest, q, band],
  );

  const hasActive = Boolean(q || band !== "all");

  return (
    <div className="space-y-8">
      <TableFilterBar
        searchLabel="Filter station tables by name or 3-letter CRS code"
        searchPlaceholder="e.g. Waterloo, WAT, Birmingham, or BHM..."
        searchValue={query}
        onSearchChange={setQuery}
        pillGroups={[
          {
            label: "Traffic & delays",
            value: band,
            onChange: (v) => setBand(v as typeof band),
            options: [
              { id: "all", label: "All stations" },
              { id: "100plus", label: "100+ trains/day" },
              { id: "500plus", label: "500+ trains/day" },
              { id: "delayed", label: "5m+ avg delay" },
            ],
          },
        ]}
        summaryText={`Showing ${filteredBusiest.length} busiest · ${filteredQuietest.length} quietest stations`}
        hasActiveFilters={hasActive}
        onReset={() => {
          setQuery("");
          setBand("all");
        }}
      />

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Busiest Stations (Trains per Day)
        </h2>
        <StationFrequencyTable
          caption="Busiest UK stations by passenger train frequency"
          rows={filteredBusiest}
          initialDirection="descending"
          emptyMessage="No busiest stations matched your filters."
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Quietest Tracked Stations
        </h2>
        <StationFrequencyTable
          caption="Quietest UK stations by passenger train frequency"
          rows={filteredQuietest}
          initialDirection="ascending"
          emptyMessage="No quietest stations matched your filters."
        />
      </section>
    </div>
  );
}

export function PunctualityExplorer({
  operators,
  routes,
}: {
  operators: OperatorLeaderboardRow[];
  routes: RouteLeaderboardRow[];
}) {
  const [query, setQuery] = useState("");
  const [toc, setToc] = useState("ALL");
  const [ppmBand, setPpmBand] = useState<"all" | "90" | "85" | "under80">("all");

  const q = query.trim().toLowerCase();
  const operatorOptions = useMemo(
    () =>
      buildOperatorSelectOptions([
        ...operators.map((o) => ({ tocCode: o.tocCode, label: o.name })),
        ...routes.map((r) => ({
          tocCode: r.tocCode,
          label: r.operatorShortName,
        })),
      ]),
    [operators, routes],
  );

  const matchPpm = (ppm: number) => {
    if (ppmBand === "90") return ppm >= 90;
    if (ppmBand === "85") return ppm >= 85;
    if (ppmBand === "under80") return ppm < 80;
    return true;
  };

  const filteredOperators = useMemo(
    () =>
      operators.filter((o) => {
        if (toc !== "ALL" && o.tocCode !== toc) return false;
        if (!matchPpm(o.ppmPct)) return false;
        return matchesQuery(q, [o.name, o.shortName, o.tocCode]);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [operators, q, toc, ppmBand],
  );

  const filteredRoutes = useMemo(
    () =>
      routes.filter((r) => {
        if (toc !== "ALL" && r.tocCode !== toc) return false;
        if (!matchPpm(r.ppmPct)) return false;
        return matchesQuery(q, [
          r.originName,
          r.destName,
          r.originCrs,
          r.destCrs,
          r.operatorName,
          r.operatorShortName,
          r.tocCode,
        ]);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routes, q, toc, ppmBand],
  );

  const hasActive = Boolean(q || toc !== "ALL" || ppmBand !== "all");

  return (
    <div className="space-y-8">
      <TableFilterBar
        searchLabel="Filter punctual operators and routes"
        searchPlaceholder="e.g. c2c, Chiltern, Norwich, or London..."
        searchValue={query}
        onSearchChange={setQuery}
        selectLabel="Operator"
        selectValue={toc}
        onSelectChange={setToc}
        selectOptions={operatorOptions}
        pillGroups={[
          {
            label: "PPM band",
            value: ppmBand,
            onChange: (v) => setPpmBand(v as typeof ppmBand),
            options: [
              { id: "all", label: "All" },
              { id: "90", label: "90%+ PPM" },
              { id: "85", label: "85%+ PPM" },
              { id: "under80", label: "Under 80% PPM" },
            ],
          },
        ]}
        summaryText={`Showing ${filteredOperators.length} operators · ${filteredRoutes.length} routes`}
        hasActiveFilters={hasActive}
        onReset={() => {
          setQuery("");
          setToc("ALL");
          setPpmBand("all");
        }}
      />

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Operators by PPM Punctuality
        </h2>
        <OperatorLeaderboardTable
          caption="Train operating companies ranked by Public Performance Measure"
          rows={filteredOperators}
          initialSortKey="ppm"
          emptyMessage="No operators matched your punctuality filters."
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Most Punctual Routes
        </h2>
        <RouteLeaderboardTable
          caption="Most punctual UK rail routes"
          rows={filteredRoutes}
          mode="punctuality"
          emptyMessage="No routes matched your punctuality filters."
        />
      </section>
    </div>
  );
}
