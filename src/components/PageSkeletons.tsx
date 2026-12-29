import Link from "next/link";
import { buildCorridorSlug, type HomeCorridorEntry } from "@/lib/saved-rail";
import { RailyLogo } from "./RailyLogo";

export function KpiGridSkeleton({
  count = 4,
  colsClassName = "grid-cols-2 gap-3 sm:grid-cols-4",
}: {
  count?: number;
  colsClassName?: string;
}) {
  return (
    <div
      className={`raily-skeleton grid ${colsClassName}`}
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="raily-skeleton-surface space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5"
        >
          <div className="raily-skeleton-bar h-2.5 w-16" />
          <div className="raily-skeleton-bar h-5 w-20" />
          <div className="raily-skeleton-bar h-2.5 w-24 max-w-full" />
        </div>
      ))}
    </div>
  );
}

export function TripListSkeleton({
  rows = 4,
  compact = false,
}: {
  rows?: number;
  compact?: boolean;
}) {
  return (
    <div
      className="raily-skeleton divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={compact ? "space-y-2 py-3" : "space-y-2.5 py-4"}>
          <div className="flex items-center justify-between gap-3">
            <div className="raily-skeleton-bar h-4 w-44 max-w-[70%]" />
            <div className="raily-skeleton-bar h-4 w-14 shrink-0" />
          </div>
          {!compact ? <div className="raily-skeleton-bar h-3 w-56 max-w-[80%]" /> : null}
          <div
            className={`raily-skeleton-block w-full ${compact ? "h-7" : "h-8"}`}
          />
        </div>
      ))}
    </div>
  );
}

export function TableBodySkeleton({ rows = 7 }: { rows?: number }) {
  return (
    <div
      className="raily-skeleton raily-skeleton-surface rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="space-y-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="raily-skeleton-bar h-8 w-full" />
        ))}
      </div>
    </div>
  );
}

export function CorridorLiveBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-5"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="space-y-2.5">
        <div className="raily-skeleton-block h-36 w-full" />
        <div className="raily-skeleton-bar h-4 w-64 max-w-full" />
      </div>
      <div className="space-y-3">
        <div className="raily-skeleton-bar h-7 w-full" />
        <TripListSkeleton rows={5} />
      </div>
    </div>
  );
}

export function CorridorHistoryBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-6"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <KpiGridSkeleton count={4} colsClassName="grid-cols-2 gap-2.5 sm:grid-cols-4" />
      <div className="raily-skeleton-block h-10 w-full" />
      <div className="raily-skeleton-block h-56 w-full" />
      <div className="raily-skeleton-block h-40 w-full" />
    </div>
  );
}

export function CorridorReliabilityBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-6 py-1"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="raily-skeleton-block h-8 w-40" />
        <div className="raily-skeleton-block h-8 w-44" />
      </div>
      <KpiGridSkeleton count={4} />
      <div className="space-y-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="raily-skeleton-bar h-9 w-full" />
        ))}
      </div>
    </div>
  );
}

export function StationCrowdingBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-8"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <KpiGridSkeleton count={4} colsClassName="grid-cols-2 gap-2.5 sm:grid-cols-4" />
      <div className="raily-skeleton-block h-52 w-full" />
      <div className="space-y-2 border-t border-[var(--border-subtle)] pt-6">
        <div className="raily-skeleton-bar mb-3 h-4 w-44" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="raily-skeleton-bar h-9 w-full" />
        ))}
      </div>
    </div>
  );
}

export function StationTimetableToggleSkeleton() {
  return (
    <div
      className="raily-skeleton border-t border-[var(--border-subtle)] pt-5"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="py-2">
        <div className="raily-skeleton-bar h-5 w-72 max-w-full" />
      </div>
    </div>
  );
}

export function StationTimetableBodySkeleton() {
  return (
    <div
      className="raily-skeleton mt-4 space-y-4"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="raily-skeleton-block h-9 w-64 max-w-full" />
      <TableBodySkeleton rows={6} />
    </div>
  );
}

export function CrowdingHubBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-10"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="space-y-3">
        <div className="raily-skeleton-bar h-6 w-56 max-w-full" />
        <TripListSkeleton rows={3} />
      </div>
      <div className="space-y-3">
        <div className="raily-skeleton-bar h-6 w-60 max-w-full" />
        <TableBodySkeleton rows={6} />
      </div>
    </div>
  );
}

export function BusiestTrainsNowSkeleton() {
  return (
    <div
      className="raily-skeleton space-y-3"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="flex items-center justify-between gap-2">
        <div className="raily-skeleton-bar h-5 w-44" />
        <div className="raily-skeleton-block h-8 w-28" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="raily-skeleton-surface space-y-2.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="raily-skeleton-bar h-4 w-36" />
              <div className="raily-skeleton-bar h-4 w-10" />
            </div>
            <div className="raily-skeleton-bar h-3 w-28" />
            <div className="raily-skeleton-block h-7 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function NetworkStatsBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-6"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="flex flex-wrap gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="raily-skeleton-block h-9 w-28" />
        ))}
      </div>
      <KpiGridSkeleton count={4} />
      <div className="raily-skeleton-block h-56 w-full" />
    </div>
  );
}

export function OperatorBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-8"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <KpiGridSkeleton count={4} colsClassName="grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" />
      <TableBodySkeleton rows={6} />
    </div>
  );
}

export function RouteProfileBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-8"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <KpiGridSkeleton count={4} colsClassName="grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" />
      <div className="space-y-4">
        <div className="raily-skeleton-block h-9 w-full" />
        <TableBodySkeleton rows={6} />
      </div>
    </div>
  );
}

export function TrainBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-6"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="border-b border-[var(--border-subtle)] pb-2.5">
        <div className="raily-skeleton-bar h-5 w-48" />
      </div>
      <div className="raily-skeleton-block h-24 w-full" />
      <div className="space-y-2.5">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="raily-skeleton-bar h-9 w-full" />
        ))}
      </div>
    </div>
  );
}

export function TripHistoryBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-6"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <KpiGridSkeleton count={4} colsClassName="grid-cols-2 gap-2.5 sm:grid-cols-4" />
      <div className="raily-skeleton-block h-9 w-full" />
      <div className="raily-skeleton-block h-56 w-full" />
    </div>
  );
}

export function TrainClassBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-8"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="raily-skeleton-block h-7 w-24" />
          <div className="raily-skeleton-block h-7 w-28" />
        </div>
        <div className="raily-skeleton-bar h-3.5 w-32" />
      </div>
      <KpiGridSkeleton count={4} colsClassName="grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" />
      <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-6">
        <div className="raily-skeleton-bar h-6 w-64 max-w-full" />
        <div className="raily-skeleton-bar h-4 w-full" />
        <div className="raily-skeleton-bar h-4 w-11/12" />
        <div className="raily-skeleton-bar h-4 w-4/5" />
      </div>
      <div className="space-y-4">
        <div className="raily-skeleton-bar h-6 w-56 max-w-full" />
        <TableBodySkeleton rows={8} />
      </div>
      <div className="space-y-4">
        <div className="raily-skeleton-bar h-6 w-40" />
        <TableBodySkeleton rows={6} />
      </div>
    </div>
  );
}

export function JourneyResultsSkeleton() {
  return (
    <div
      className="raily-skeleton space-y-8"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <KpiGridSkeleton count={4} />
      <TableBodySkeleton rows={6} />
    </div>
  );
}

export function DelayRepayLookupSkeleton() {
  return (
    <div
      className="raily-skeleton space-y-4"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="raily-skeleton-block h-32 w-full" />
      <div className="space-y-2.5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="raily-skeleton-bar h-10 w-full" />
        ))}
      </div>
    </div>
  );
}

export function RandomRideBodySkeleton() {
  return (
    <div
      className="raily-skeleton space-y-5"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="raily-skeleton-block h-11 w-44" />
        <div className="raily-skeleton-block h-11 w-32" />
      </div>
      <div className="overflow-hidden rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="raily-skeleton-bar h-11 w-full rounded-none" />
        <div className="border-t border-[var(--border-subtle)] px-4 py-3 sm:px-6">
          <div className="raily-skeleton-block mx-auto h-11 w-56 max-w-full" />
        </div>
        <div className="min-h-[420px] p-4 sm:p-6">
          <div className="raily-skeleton-block h-[360px] w-full" />
        </div>
      </div>
    </div>
  );
}

export function HomeReturningSkeleton({
  corridors,
  selectedKey,
  reversed = false,
}: {
  corridors: HomeCorridorEntry[];
  selectedKey?: string | null;
  reversed?: boolean;
}) {
  const active =
    (selectedKey
      ? corridors.find((c) => c.key === selectedKey)
      : undefined) ??
    corridors[0] ??
    null;
  const activeFromName = active
    ? reversed
      ? active.toName
      : active.fromName
    : null;
  const activeToName = active
    ? reversed
      ? active.fromName
      : active.toName
    : null;
  const activeSlug =
    activeFromName && activeToName
      ? buildCorridorSlug(activeFromName, activeToName)
      : null;

  return (
    <div className="space-y-10">
      <section
        aria-label="Find train crowding"
        className="space-y-6 pt-2 sm:pt-4"
      >
        <div className="flex flex-col items-center space-y-2 text-center">
          <RailyLogo variant="full" size="lg" />
          <h1 className="font-sans text-sm font-normal text-[var(--text-muted)] sm:text-base">
            Live UK train &amp; carriage crowding
          </h1>
        </div>

        <div
          className="raily-skeleton grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_48px_minmax(0,1fr)_auto]"
          aria-busy="true"
          aria-hidden="true"
          inert
        >
          <div className="raily-skeleton-block h-12 w-full" />
          <div className="raily-skeleton-block hidden h-12 w-12 sm:block" />
          <div className="raily-skeleton-block h-12 w-full" />
          <div className="raily-skeleton-block h-12 w-full sm:w-24" />
        </div>
      </section>

      <section
        aria-label="Live trains and saved departures"
        className="space-y-6 border-t border-[var(--border-subtle)] pt-6"
      >
        {corridors.length > 0 && active && activeSlug ? (
          <div className="space-y-3">
            {corridors.length > 1 ? (
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Your routes"
              >
                {corridors.map((c) => {
                  const isSelected = c.key === active.key;
                  const slug = buildCorridorSlug(c.fromName, c.toName);
                  return (
                    <Link
                      key={c.key}
                      href={`/crowding/${encodeURIComponent(slug)}`}
                      className={`inline-flex h-8 items-center rounded-[3px] border px-2.5 text-xs font-medium transition-colors ${
                        isSelected
                          ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {c.fromName} → {c.toName}
                    </Link>
                  );
                })}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <h2 className="truncate font-serif text-lg font-semibold text-[var(--text-primary)]">
                <Link
                  href={`/crowding/${encodeURIComponent(activeSlug)}`}
                  className="hover:underline"
                >
                  {activeFromName} → {activeToName}
                </Link>
              </h2>

              <div className="flex items-center gap-4 text-xs">
                <Link
                  href={`/crowding/${encodeURIComponent(activeSlug)}/history`}
                  className="font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] hover:underline"
                >
                  Route history
                </Link>
                <Link
                  href={`/crowding/${encodeURIComponent(activeSlug)}`}
                  className="font-medium text-[var(--text-primary)] hover:underline"
                >
                  Full timetable →
                </Link>
              </div>
            </div>
          </div>
        ) : null}

        <TripListSkeleton rows={3} compact />
      </section>
    </div>
  );
}
