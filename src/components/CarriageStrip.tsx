import Link from "next/link";
import type {
  CoachCrowdingPoint,
  CorridorServiceCrowding,
} from "@/lib/queries/crowding";
import { formatTimeHm } from "@/lib/format";

export function TrainSilhouette({
  coaches,
  overallPct,
  typicalOverallPct = null,
  carriageCount = null,
  isTypical = false,
  isCancelled = false,
  size = "md",
  showLegend = false,
}: {
  coaches: CoachCrowdingPoint[];
  overallPct: number | null;
  typicalOverallPct?: number | null;
  carriageCount?: number | null;
  isTypical?: boolean;
  isCancelled?: boolean;
  size?: "sm" | "md";
  showLegend?: boolean;
}) {
  const boxHeight = size === "sm" ? "h-8 sm:h-9" : "h-10 sm:h-11";

  // Cancelled or no crowding telemetry: single empty outlined train silhouette
  if (isCancelled || (coaches.length === 0 && overallPct == null)) {
    return (
      <div className="space-y-1.5">
        <div className="relative pb-[3px]">
          <div
            className={`w-full rounded-tl-[18px] rounded-bl-[3px] rounded-tr-[8px] rounded-br-[3px] border-[1.5px] border-dashed border-[var(--border-control)] bg-transparent ${boxHeight}`}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--train-border)]/25"
            aria-hidden="true"
          />
        </div>
        <p className="font-mono text-[11px] text-[var(--text-muted)]">
          {isCancelled
            ? "Cancelled"
            : carriageCount
              ? `${carriageCount} carriages · no crowding data`
              : "No crowding data"}
        </p>
      </div>
    );
  }

  // Whole-train fallback: ONE continuous undivided silhouette filled bottom-up
  if (coaches.length === 0 && overallPct != null) {
    const clamped = Math.max(0, Math.min(100, overallPct));
    const typicalClamped =
      !isTypical && typicalOverallPct != null
        ? Math.max(0, Math.min(100, typicalOverallPct))
        : null;
    const hasBoth = typicalClamped != null;

    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <span>
            Whole train{carriageCount ? ` · ${carriageCount} cars` : ""}
          </span>
          {hasBoth || showLegend ? (
            <span className="inline-flex items-center gap-3 font-mono text-[10px]">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2 w-2 bg-[var(--train-ink)]" aria-hidden="true" />
                Live
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="inline-block h-2 w-2 border border-[var(--train-typical-line)]/50 bg-[var(--train-typical)]"
                  aria-hidden="true"
                />
                Usual
              </span>
            </span>
          ) : null}
        </div>

        <div
          className="relative pb-[3px]"
          role="img"
          aria-label={`Whole train ${clamped}%${isTypical ? " typical" : " live"}${typicalClamped != null ? `, usually ${typicalClamped}%` : ""}`}
        >
          <div
            className={`relative flex w-full items-end overflow-hidden rounded-tl-[18px] rounded-bl-[3px] rounded-tr-[8px] rounded-br-[3px] border-[1.5px] border-[var(--train-border)] bg-[var(--train-empty)] ${boxHeight}`}
          >
            {isTypical ? (
              <div
                className="w-full border-t-[1.5px] border-[var(--train-ink)]/70 bg-[var(--train-typical)] transition-[height] duration-200"
                style={{ height: clamped === 0 ? "0%" : `${Math.max(4, clamped)}%` }}
              />
            ) : (
              <>
                {typicalClamped != null ? (
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-0 border-t border-dashed border-[var(--train-typical-line)] bg-[var(--train-typical)]"
                    style={{
                      height:
                        typicalClamped === 0 ? "0%" : `${Math.max(4, typicalClamped)}%`,
                    }}
                  />
                ) : null}
                <div
                  className={`relative bg-[var(--train-ink)] transition-[height] duration-200 ${
                    typicalClamped != null ? "mx-[4px] w-[calc(100%-8px)]" : "w-full"
                  }`}
                  style={{ height: clamped === 0 ? "0%" : `${Math.max(3, clamped)}%` }}
                />
                {typicalClamped != null && clamped > typicalClamped && typicalClamped >= 6 ? (
                  <div
                    className="pointer-events-none absolute inset-x-[4px] border-t border-dashed border-[var(--bg-page)]/80"
                    style={{ bottom: `${typicalClamped}%` }}
                  />
                ) : null}
              </>
            )}
          </div>
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--train-border)]/35"
            aria-hidden="true"
          />
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className="font-semibold text-[var(--text-primary)]">
            {clamped}%
          </span>
          <span className="text-[var(--text-muted)]">
            {isTypical
              ? "typical"
              : typicalClamped != null
                ? `live · usually ${typicalClamped}%`
                : "live"}
          </span>
        </div>
      </div>
    );
  }

  // Per-carriage mode: segmented horizontal train on rail with exact % beneath every carriage
  const isWide = coaches.length > 10;
  const hasAnyTypicalOverlay =
    !isTypical && coaches.some((c) => c.typicalPct != null);
  const firstCoach = coaches[0]?.coachNumber ?? "1";
  const lastCoach = coaches[coaches.length - 1]?.coachNumber ?? String(coaches.length);

  const gridStyle = {
    gridTemplateColumns: isWide
      ? `repeat(${coaches.length}, minmax(32px, 1fr))`
      : `repeat(${coaches.length}, minmax(0, 1fr))`,
  };

  const innerTrain = (
    <div className={isWide ? "min-w-max space-y-1" : "w-full space-y-1"}>
      {/* Coach numbers */}
      <div className="grid gap-[4px]" style={gridStyle}>
        {coaches.map((c, idx) => (
          <span
            key={`lbl-${c.coachNumber}-${idx}`}
            className="truncate text-center font-mono text-[10px] leading-none text-[var(--text-muted)]"
          >
            {c.coachNumber}
          </span>
        ))}
      </div>

      {/* Train silhouette sitting on track */}
      <div className="relative pb-[3px]">
        <div className="grid items-end gap-[4px]" style={gridStyle}>
          {coaches.map((c, idx) => {
            const clamped = Math.max(0, Math.min(100, c.loadingPct));
            const typicalClamped =
              !isTypical && c.typicalPct != null
                ? Math.max(0, Math.min(100, c.typicalPct))
                : null;
            const isFirst = idx === 0;
            const isLast = idx === coaches.length - 1 && coaches.length > 1;
            const shapeClass = isFirst
              ? "rounded-tl-[16px] rounded-bl-[3px] rounded-tr-[2px] rounded-br-[2px]"
              : isLast
                ? "rounded-tr-[8px] rounded-br-[3px] rounded-tl-[2px] rounded-bl-[2px]"
                : "rounded-[2px]";
            const isFirstClass =
              c.coachClass && c.coachClass.toLowerCase().includes("first");
            const hasAccToilet =
              c.toiletType && c.toiletType.toLowerCase().includes("access");
            const titleText = `Coach ${c.coachNumber}: ${c.loadingPct}%${
              isTypical
                ? " typical"
                : c.typicalPct != null
                  ? ` live (usually ${c.typicalPct}%)`
                  : " live"
            }${isFirstClass ? " · First Class" : ""}${
              hasAccToilet ? " · Accessible WC" : ""
            }`;

            return (
              <div
                key={`car-${c.coachNumber}-${idx}`}
                className="relative min-w-0"
                title={titleText}
              >
                <div
                  className={`relative flex w-full items-end overflow-hidden border-[1.5px] border-[var(--train-border)] bg-[var(--train-empty)] ${shapeClass} ${boxHeight}`}
                >
                  {isTypical ? (
                    <div
                      className="w-full border-t-[1.5px] border-[var(--train-ink)]/70 bg-[var(--train-typical)] transition-[height] duration-200"
                      style={{
                        height: clamped === 0 ? "0%" : `${Math.max(4, clamped)}%`,
                      }}
                    />
                  ) : (
                    <>
                      {typicalClamped != null ? (
                        <div
                          className="pointer-events-none absolute inset-x-0 bottom-0 border-t border-dashed border-[var(--train-typical-line)] bg-[var(--train-typical)]"
                          style={{
                            height:
                              typicalClamped === 0
                                ? "0%"
                                : `${Math.max(4, typicalClamped)}%`,
                          }}
                        />
                      ) : null}
                      <div
                        className={`relative bg-[var(--train-ink)] transition-[height] duration-200 ${
                          typicalClamped != null
                            ? "mx-[2px] w-[calc(100%-4px)]"
                            : "w-full"
                        }`}
                        style={{
                          height: clamped === 0 ? "0%" : `${Math.max(3, clamped)}%`,
                        }}
                      />
                      {typicalClamped != null &&
                      clamped > typicalClamped &&
                      typicalClamped >= 6 ? (
                        <div
                          className="pointer-events-none absolute inset-x-[2px] border-t border-dashed border-[var(--bg-page)]/80"
                          style={{ bottom: `${typicalClamped}%` }}
                        />
                      ) : null}
                    </>
                  )}
                </div>
                {idx < coaches.length - 1 ? (
                  <span
                    className="pointer-events-none absolute -right-[4px] top-1/2 h-[3px] w-[4px] -translate-y-1/2 bg-[var(--train-border)]"
                    aria-hidden="true"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--train-border)]/35"
          aria-hidden="true"
        />
      </div>

      {/* Exact numeric percentage per carriage */}
      <div className="grid gap-[4px] pt-0.5" style={gridStyle}>
        {coaches.map((c, idx) => (
          <span
            key={`pct-${c.coachNumber}-${idx}`}
            className="text-center font-mono text-[11px] font-semibold leading-none tabular-nums text-[var(--text-primary)]"
          >
            {c.loadingPct}%
          </span>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-1.5" aria-label={`All ${coaches.length} carriages crowding`}>
      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span>
          Front ← · Coaches {firstCoach}–{lastCoach}
        </span>
        {hasAnyTypicalOverlay || showLegend ? (
          <span className="inline-flex items-center gap-3 font-mono text-[10px]">
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2 w-2 bg-[var(--train-ink)]" aria-hidden="true" />
              Live
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2 w-2 border border-[var(--train-typical-line)]/50 bg-[var(--train-typical)]"
                aria-hidden="true"
              />
              Usual
            </span>
          </span>
        ) : isTypical ? (
          <span className="inline-flex items-center gap-1 font-mono text-[10px]">
            <span
              className="inline-block h-2 w-2 border border-[var(--train-ink)]/60 bg-[var(--train-typical)]"
              aria-hidden="true"
            />
            Typical
          </span>
        ) : null}
      </div>

      {isWide ? (
        <div
          tabIndex={0}
          role="region"
          aria-label={`All ${coaches.length} carriages crowding`}
          className="no-scrollbar overflow-x-auto pb-1"
        >
          {innerTrain}
        </div>
      ) : (
        innerTrain
      )}
    </div>
  );
}

export function AllCarriagesGrid({
  coaches,
  isTypical = false,
  compact = false,
}: {
  coaches: CoachCrowdingPoint[];
  isTypical?: boolean;
  compact?: boolean;
}) {
  return (
    <TrainSilhouette
      coaches={coaches}
      overallPct={null}
      isTypical={isTypical}
      size={compact ? "sm" : "md"}
    />
  );
}

export function TrainCrowdingRow({
  service,
  showDestination = false,
  compact = false,
}: {
  service: CorridorServiceCrowding;
  showDestination?: boolean;
  compact?: boolean;
}) {
  const depLabel = formatTimeHm(
    service.actualDeparture ?? service.scheduledDeparture,
  );
  const arrLabel = formatTimeHm(
    service.actualArrival ?? service.scheduledArrival,
  );
  const isDelayed =
    service.depDelayMin != null &&
    service.depDelayMin > 1 &&
    !service.isCancelled;
  const isLive =
    service.crowdingTier === "live_coaches" ||
    service.crowdingTier === "live_train";
  const isTypical =
    service.crowdingTier === "typical_coaches" ||
    service.crowdingTier === "typical_train";

  const hasDetails =
    service.coaches.length > 0 ||
    service.segmentStops.length > 0 ||
    service.totalSeats != null;

  const metaNote = service.isCancelled
    ? null
    : isLive && service.weighedAtName
      ? `Live · weighed at ${service.weighedAtName}${
          service.weighedAtAgoMin != null
            ? service.weighedAtAgoMin === 0
              ? " just now"
              : ` ${service.weighedAtAgoMin}m ago`
            : ""
        }`
      : null;

  const rowHeader = (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
          <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {depLabel}
          </span>
          {isDelayed ? (
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              +{service.depDelayMin}m
            </span>
          ) : null}
          {showDestination ? (
            <span className="truncate font-medium text-[var(--text-primary)]">
              → {service.trainDestName}
            </span>
          ) : arrLabel !== "-" ? (
            <span className="font-mono tabular-nums text-[var(--text-muted)]">
              → {arrLabel}
            </span>
          ) : null}
          {service.depPlatform ? (
            <span className="font-mono text-[var(--text-muted)]">
              Plat {service.depPlatform}
            </span>
          ) : null}
          <span className="truncate text-[var(--text-muted)]">
            {service.operatorShortName}
          </span>
        </div>

        <div className="shrink-0 font-mono text-xs tabular-nums">
          {service.isCancelled ? (
            <span className="text-[var(--text-muted)]">Cancelled</span>
          ) : service.overallPct != null ? (
            <span className="font-semibold text-[var(--text-primary)]">
              {service.overallPct}%
              {isTypical ? (
                <span className="ml-1 font-normal text-[var(--text-muted)]">
                  typ
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
      </div>

      <TrainSilhouette
        coaches={service.coaches}
        overallPct={service.overallPct}
        typicalOverallPct={service.typicalOverallPct}
        carriageCount={service.carriageCount}
        isTypical={isTypical}
        isCancelled={service.isCancelled}
        size={compact ? "sm" : "md"}
      />

      {metaNote ? (
        <p className="text-[11px] text-[var(--text-muted)]">{metaNote}</p>
      ) : null}
    </div>
  );

  if (!hasDetails || service.isCancelled) {
    return <div className="py-4">{rowHeader}</div>;
  }

  return (
    <details className="group py-4">
      <summary className="cursor-pointer list-none select-none transition-opacity hover:opacity-85 [&::-webkit-details-marker]:hidden">
        {rowHeader}
      </summary>

      <div className="mt-3.5 space-y-4 border-t border-[var(--border-subtle)] pt-3.5">
        {service.coaches.length > 0 ? (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-5">
            {service.coaches.map((c, idx) => {
              const attrs: string[] = [];
              if (c.coachClass) attrs.push(c.coachClass);
              if (c.toiletType) {
                attrs.push(
                  c.toiletType.toLowerCase().includes("access")
                    ? "Accessible WC"
                    : "WC",
                );
              }
              return (
                <div
                  key={`${c.coachNumber}-det-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-medium text-[var(--text-primary)]">
                      Coach {c.coachNumber}
                    </span>
                    {attrs.length > 0 ? (
                      <p className="truncate text-[10px] text-[var(--text-muted)]">
                        {attrs.join(" · ")}
                      </p>
                    ) : c.typicalPct != null && !isTypical ? (
                      <p className="text-[10px] text-[var(--text-muted)]">
                        usually {c.typicalPct}%
                      </p>
                    ) : null}
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                    {c.loadingPct}%
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}

        {service.segmentStops.length > 0 ? (
          <div className="no-scrollbar flex items-stretch gap-1.5 overflow-x-auto pb-1">
            {service.segmentStops.map((st, idx) => {
              const pct = st.loadingPct ?? st.typicalPct;
              const isTyp = st.loadingPct == null && st.typicalPct != null;
              return (
                <div
                  key={`${st.tiploc}-${idx}`}
                  className={`flex min-w-[92px] shrink-0 flex-col justify-between rounded-[2px] border px-2 py-1.5 text-[11px] ${
                    st.isOrigin || st.isDest
                      ? "border-[var(--train-border)] bg-[var(--bg-surface)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-page)]"
                  }`}
                >
                  <div className="truncate font-medium text-[var(--text-primary)]">
                    {st.stationName}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 font-mono">
                    <span className="text-[var(--text-muted)]">
                      {formatTimeHm(st.scheduledTime)}
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {pct != null ? `${pct}%${isTyp ? "*" : ""}` : "-"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          <span>
            {service.trainOriginName} → {service.trainDestName}
            {service.totalSeats ? ` · ${service.totalSeats} seats` : ""}
          </span>
          <Link
            href={`/train/${encodeURIComponent(service.rid)}`}
            className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-75"
          >
            Train details →
          </Link>
        </div>
      </div>
    </details>
  );
}
