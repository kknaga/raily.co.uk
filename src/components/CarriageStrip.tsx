import Link from "next/link";
import type {
  CoachCrowdingPoint,
  CorridorServiceCrowding,
  CrowdingTier,
} from "@/lib/queries/crowding";
import { formatTimeHm } from "@/lib/format";
import { OperatorLogo } from "./OperatorLogo";

export function crowdingColorVars(pct: number): {
  text: string;
  bar: string;
  tint: string;
  label: string;
} {
  if (pct >= 85) {
    return {
      text: "text-[var(--crowd-very-busy)]",
      bar: "bg-[var(--crowd-very-busy)]",
      tint: "bg-[var(--crowd-very-busy-tint)] border-[var(--crowd-very-busy)]/30",
      label: "Very busy",
    };
  }
  if (pct >= 65) {
    return {
      text: "text-[var(--crowd-busy)]",
      bar: "bg-[var(--crowd-busy)]",
      tint: "bg-[var(--crowd-busy-tint)] border-[var(--crowd-busy)]/30",
      label: "Busy",
    };
  }
  if (pct >= 40) {
    return {
      text: "text-[var(--crowd-moderate)]",
      bar: "bg-[var(--crowd-moderate)]",
      tint: "bg-[var(--crowd-moderate-tint)] border-[var(--crowd-moderate)]/30",
      label: "Moderate",
    };
  }
  return {
    text: "text-[var(--crowd-quiet)]",
    bar: "bg-[var(--crowd-quiet)]",
    tint: "bg-[var(--crowd-quiet-tint)] border-[var(--crowd-quiet)]/30",
    label: "Quiet",
  };
}

export function CrowdingPill({
  pct,
  tier,
}: {
  pct: number | null;
  tier?: CrowdingTier;
}) {
  if (pct == null) return null;
  const tone = crowdingColorVars(pct);
  const isTypical = tier === "typical_coaches" || tier === "typical_train";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${tone.tint} ${tone.text}`}
    >
      <span>{pct}%</span>
      {isTypical ? (
        <span className="font-normal opacity-80">typical</span>
      ) : null}
    </span>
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
  if (coaches.length === 0) return null;

  const isWide = coaches.length > 10;

  return (
    <div
      className={
        isWide
          ? "no-scrollbar flex gap-1.5 overflow-x-auto pb-1"
          : "grid gap-1 sm:gap-1.5"
      }
      style={
        isWide
          ? undefined
          : {
              gridTemplateColumns: `repeat(${coaches.length}, minmax(0, 1fr))`,
            }
      }
      aria-label={`All ${coaches.length} carriages crowding`}
    >
      {coaches.map((c, idx) => {
        const clamped = Math.max(0, Math.min(100, c.loadingPct));
        const tone = crowdingColorVars(clamped);
        const barHeight = compact ? "h-8" : "h-11 sm:h-12";
        const isFirst =
          c.coachClass && c.coachClass.toLowerCase().includes("first");
        const hasAccToilet =
          c.toiletType && c.toiletType.toLowerCase().includes("access");

        return (
          <div
            key={`${c.coachNumber}-${idx}`}
            className={`flex flex-col items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-0.5 py-1.5 ${
              isWide ? "min-w-[38px] shrink-0" : "min-w-0"
            }`}
            title={`Coach ${c.coachNumber}: ${c.loadingPct}%${
              c.typicalPct != null ? ` (typical ${c.typicalPct}%)` : ""
            }${isFirst ? " · First Class" : ""}${hasAccToilet ? " · Accessible toilet" : ""}`}
          >
            <span className="truncate font-mono text-[10px] font-medium text-[var(--text-muted)]">
              {c.coachNumber}
            </span>
            <div
              className={`mt-1 flex w-full max-w-[22px] items-end overflow-hidden rounded-[2px] bg-[var(--bg-subtle)] ${barHeight}`}
            >
              <div
                className={`w-full transition-all ${tone.bar} ${isTypical ? "opacity-75" : ""}`}
                style={{ height: `${Math.max(4, clamped)}%` }}
              />
            </div>
            <span
              className={`mt-1 font-mono text-[11px] font-semibold tabular-nums leading-none ${tone.text}`}
            >
              {c.loadingPct}%
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function TrainCrowdingRow({
  service,
  originStationBusyPct,
  compact = false,
}: {
  service: CorridorServiceCrowding;
  originStationBusyPct?: number | null;
  compact?: boolean;
}) {
  const depLabel = formatTimeHm(
    service.actualDeparture ?? service.scheduledDeparture,
  );
  const schedLabel = formatTimeHm(service.scheduledDeparture);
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

  const headerContent = (
    <div className="space-y-2.5">
      {/* Top row: Departure, Operator, Platform/Delay, Overall % */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
            {depLabel}
          </span>
          {isDelayed && schedLabel !== depLabel ? (
            <span className="font-mono text-xs text-[var(--signal-amber)] tabular-nums">
              (sched {schedLabel}, +{service.depDelayMin}m)
            </span>
          ) : null}
          <span className="text-xs text-[var(--text-muted)]">
            → {arrLabel}
          </span>
          {service.depPlatform ? (
            <span className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)]">
              Plat {service.depPlatform}
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <OperatorLogo tocCode={service.tocCode} size="xs" />
            <span className="truncate">{service.operatorShortName}</span>
          </span>
          {service.carriageCount ? (
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              · {service.carriageCount} cars
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {service.isCancelled ? (
            <span className="rounded-[2px] border border-[var(--signal-crimson)]/30 bg-[var(--signal-crimson-tint)] px-2 py-0.5 text-[11px] font-semibold text-[var(--signal-crimson)]">
              Cancelled
            </span>
          ) : (
            <CrowdingPill
              pct={service.overallPct}
              tier={service.crowdingTier}
            />
          )}
        </div>
      </div>

      {/* Middle row: Full carriage strip OR clean fallback */}
      {service.isCancelled ? null : service.coaches.length > 0 ? (
        <div className="space-y-1">
          <AllCarriagesGrid
            coaches={service.coaches}
            isTypical={isTypical}
            compact={compact}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>
              {isLive && service.weighedAtName
                ? `Live · weighed at ${service.weighedAtName}${
                    service.weighedAtAgoMin != null
                      ? service.weighedAtAgoMin === 0
                        ? " just now"
                        : ` (${service.weighedAtAgoMin}m ago)`
                      : ""
                  }`
                : isTypical
                  ? "Typical per-carriage profile for this train & time"
                  : "Per-carriage load"}
            </span>
            {hasDetails ? (
              <span className="font-medium text-[var(--rail-blue)]">
                Details ▾
              </span>
            ) : null}
          </div>
        </div>
      ) : service.overallPct != null ? (
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="h-2.5 flex-1 overflow-hidden rounded-[2px] bg-[var(--bg-subtle)]">
              <div
                className={`h-full ${crowdingColorVars(service.overallPct).bar} ${
                  isTypical ? "opacity-75" : ""
                }`}
                style={{
                  width: `${Math.max(4, Math.min(100, service.overallPct))}%`,
                }}
              />
            </div>
            <span
              className={`font-mono text-xs font-semibold tabular-nums ${
                crowdingColorVars(service.overallPct).text
              }`}
            >
              {service.overallPct}% train
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>
              {isLive
                ? `Whole-train live reading${service.weighedAtName ? ` at ${service.weighedAtName}` : ""}`
                : "Typical whole-train load (per-carriage sensors not published by operator)"}
            </span>
            {hasDetails ? (
              <span className="font-medium text-[var(--rail-blue)]">
                Details ▾
              </span>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-muted)]">
          <span>
            {service.trainClass ? `${service.trainClass} · ` : ""}
            {service.carriageCount
              ? `${service.carriageCount} carriages`
              : "Formation scheduled"}
            {service.totalSeats
              ? ` (${service.totalSeats.toLocaleString()} seats)`
              : ""}
            {originStationBusyPct != null
              ? ` · Station busyness ${originStationBusyPct}%`
              : ""}
          </span>
          <span className="text-[11px]">
            Operator does not publish live train loading
          </span>
        </div>
      )}
    </div>
  );

  if (!hasDetails || service.isCancelled) {
    return (
      <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 sm:p-4">
        {headerContent}
      </div>
    );
  }

  return (
    <details className="group rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-colors open:border-[var(--border-control)]">
      <summary className="cursor-pointer list-none p-3.5 select-none hover:bg-[var(--bg-subtle)]/40 sm:p-4 [&::-webkit-details-marker]:hidden">
        {headerContent}
      </summary>

      <div className="space-y-4 border-t border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 py-3.5 sm:px-4">
        {/* Per-carriage attribute breakdown */}
        {service.coaches.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              All {service.coaches.length} Carriages
            </p>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-5">
              {service.coaches.map((c, idx) => {
                const tone = crowdingColorVars(c.loadingPct);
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
                      <span className="font-mono font-semibold text-[var(--text-primary)]">
                        Car {c.coachNumber}
                      </span>
                      {attrs.length > 0 ? (
                        <p className="truncate text-[10px] text-[var(--text-muted)]">
                          {attrs.join(" · ")}
                        </p>
                      ) : c.typicalPct != null && !isTypical ? (
                        <p className="text-[10px] text-[var(--text-muted)]">
                          typ {c.typicalPct}%
                        </p>
                      ) : null}
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums ${tone.text}`}
                    >
                      {c.loadingPct}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Stop-by-stop crowding along journey */}
        {service.segmentStops.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Crowding Along Route
            </p>
            <div className="no-scrollbar flex items-stretch gap-1.5 overflow-x-auto pb-1">
              {service.segmentStops.map((st, idx) => {
                const pct = st.loadingPct ?? st.typicalPct;
                const isTyp = st.loadingPct == null && st.typicalPct != null;
                return (
                  <div
                    key={`${st.tiploc}-${idx}`}
                    className={`flex min-w-[96px] shrink-0 flex-col justify-between rounded-[2px] border px-2 py-1.5 text-[11px] ${
                      st.isOrigin || st.isDest
                        ? "border-[var(--rail-blue)]/40 bg-[var(--rail-blue-tint)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    }`}
                  >
                    <div className="truncate font-medium text-[var(--text-primary)]">
                      {st.stationName}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 font-mono">
                      <span className="text-[var(--text-muted)]">
                        {formatTimeHm(st.scheduledTime)}
                      </span>
                      <span
                        className={
                          pct != null
                            ? `font-semibold tabular-nums ${crowdingColorVars(pct).text}`
                            : "text-[var(--text-muted)]"
                        }
                      >
                        {pct != null ? `${pct}%${isTyp ? "*" : ""}` : "-"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-muted)]">
          <span>
            Train: {service.trainOriginName} → {service.trainDestName}
            {service.headcode ? ` · ${service.headcode}` : ""}
            {service.totalSeats
              ? ` · ${service.totalSeats.toLocaleString()} seats`
              : ""}
          </span>
          <Link
            href={`/train/${encodeURIComponent(service.rid)}`}
            className="font-semibold text-[var(--rail-blue)] hover:underline"
          >
            Full train &amp; stops →
          </Link>
        </div>
      </div>
    </details>
  );
}
