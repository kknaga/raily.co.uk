import type { ReactNode } from "react";

export type TrainSilhouetteCoach = {
  coachNumber: string;
  loadingPct: number | null;
  typicalPct?: number | null;
  coachClass?: string | null;
  toiletType?: string | null;
  toiletStatus?: string | null;
};

export type TrainSilhouettePalette =
  | "monochrome"
  | "capacity"
  | "past"
  | "typical";
export type TrainSilhouetteSize = "xs" | "sm" | "md";

export function getCapacityTone(pct: number): {
  barVar: string;
  pastVar: string;
  tintVar: string;
  textVar: string;
  label: string;
} {
  if (pct < 50) {
    return {
      barVar: "var(--crowd-quiet)",
      pastVar: "var(--crowd-past-quiet)",
      tintVar: "var(--crowd-quiet-tint)",
      textVar: "var(--crowd-quiet)",
      label: "Seats free",
    };
  }
  if (pct < 75) {
    return {
      barVar: "var(--crowd-moderate)",
      pastVar: "var(--crowd-past-moderate)",
      tintVar: "var(--crowd-moderate-tint)",
      textVar: "var(--crowd-moderate)",
      label: "Moderate",
    };
  }
  if (pct < 90) {
    return {
      barVar: "var(--crowd-busy)",
      pastVar: "var(--crowd-past-busy)",
      tintVar: "var(--crowd-busy-tint)",
      textVar: "var(--crowd-busy)",
      label: "Busy",
    };
  }
  return {
    barVar: "var(--crowd-very-busy)",
    pastVar: "var(--crowd-past-very-busy)",
    tintVar: "var(--crowd-very-busy-tint)",
    textVar: "var(--crowd-very-busy)",
    label: "Very crowded",
  };
}

export function getPastCapacityStyle(pct: number) {
  const tone = getCapacityTone(pct);
  return {
    backgroundColor: tone.pastVar,
    forcedColorAdjust: "none" as const,
  };
}

export function getTypicalCapacityStyle(pct: number, stripePx = 2, withBorder = false) {
  const tone = getCapacityTone(pct);
  return {
    backgroundColor: tone.tintVar,
    backgroundImage: `repeating-linear-gradient(-45deg, ${tone.pastVar} 0 ${stripePx}px, transparent ${stripePx}px ${stripePx * 2.5}px)`,
    ...(withBorder ? { borderColor: tone.pastVar } : {}),
    forcedColorAdjust: "none" as const,
  };
}

export function getCancelledHatchStyle(stripePx = 1.5) {
  return {
    backgroundColor: "var(--signal-crimson-tint)",
    backgroundImage: `repeating-linear-gradient(-45deg, var(--signal-crimson) 0 ${stripePx}px, transparent ${stripePx}px ${stripePx * 4}px)`,
    forcedColorAdjust: "none" as const,
  };
}

function getBorderColorClass(palette: TrainSilhouettePalette): string {
  return palette === "past" || palette === "typical"
    ? "border-[var(--train-muted-border)]"
    : "border-[var(--train-border)]";
}

function getEmptyBgClass(palette: TrainSilhouettePalette): string {
  return palette === "monochrome"
    ? "bg-[var(--train-empty)]"
    : "bg-[var(--bg-page)]";
}

function getTrackLineClass(
  palette: TrainSilhouettePalette,
  isEmptyOrCancelled: boolean,
): string {
  if (palette === "past" || palette === "typical") {
    return "bg-[var(--train-muted-border)]/35";
  }
  return isEmptyOrCancelled
    ? "bg-[var(--train-border)]/25"
    : "bg-[var(--train-border)]/35";
}

/**
 * Shared UK platform-screen train/carriage capacity silhouette.
 *
 * Guarantees identical vertical height and geometry across whole-train,
 * per-carriage, empty, and cancelled states for any given `size` so switching
 * between states (e.g. hovering calling points) produces zero layout shift.
 */
export function TrainSilhouette({
  coaches,
  overallPct = null,
  typicalOverallPct = null,
  carriageCount = null,
  isTypical = false,
  isCancelled = false,
  palette = "monochrome",
  size = "md",
  showDirection,
  showCoachLabels,
  topLabel,
  footerLabel,
  pctPrefix,
  tooltipSuffix,
  ariaLabel,
}: {
  coaches: TrainSilhouetteCoach[];
  overallPct?: number | null;
  typicalOverallPct?: number | null;
  carriageCount?: number | null;
  isTypical?: boolean;
  isCancelled?: boolean;
  palette?: TrainSilhouettePalette;
  size?: TrainSilhouetteSize;
  showDirection?: boolean;
  showCoachLabels?: boolean;
  topLabel?: string;
  footerLabel?: ReactNode;
  pctPrefix?: string;
  tooltipSuffix?: string;
  ariaLabel?: string;
}) {
  const isXs = size === "xs";
  const resolvedShowDirection = showDirection ?? !isXs;
  const resolvedShowCoachLabels = showCoachLabels ?? !isXs;

  const boxHeight = isXs
    ? "h-7"
    : size === "sm"
      ? "h-9 sm:h-10"
      : "h-11 sm:h-12";
  const borderWidth = isXs ? "border" : "border-[1.5px]";
  const borderColor = getBorderColorClass(palette);
  const emptyBg = getEmptyBgClass(palette);
  const trackPb = isXs ? "pb-[2px]" : "pb-[3px]";
  const gapClass = isXs ? "gap-[2px]" : "gap-1";
  const stackGap = isXs ? "space-y-1" : "space-y-1.5";
  const couplerBg =
    palette === "past" || palette === "typical"
      ? "bg-[var(--train-muted-border)]"
      : "bg-[var(--train-border)]";

  const wholeShape = isXs
    ? "rounded-tl-[11px] rounded-bl-[2px] rounded-tr-[7px] rounded-br-[2px]"
    : "rounded-tl-[16px] rounded-bl-[3px] rounded-tr-[10px] rounded-br-[3px]";
  const firstShape = isXs
    ? "rounded-tl-[11px] rounded-bl-[2px] rounded-tr-[2px] rounded-br-[2px]"
    : "rounded-tl-[16px] rounded-bl-[3px] rounded-tr-[3px] rounded-br-[3px]";
  const lastShape = isXs
    ? "rounded-tr-[7px] rounded-br-[2px] rounded-tl-[2px] rounded-bl-[2px]"
    : "rounded-tr-[10px] rounded-br-[3px] rounded-tl-[3px] rounded-bl-[3px]";
  const midShape = isXs ? "rounded-[2px]" : "rounded-[3px]";

  const minFillPct = isXs ? 5 : 4;
  const hasCoaches = coaches.length > 0;
  const isEmptyOrCancelled = isCancelled || (!hasCoaches && overallPct == null);
  const trackLineClass = getTrackLineClass(palette, isEmptyOrCancelled);
  const isWide = !isXs && coaches.length > 10;

  const fillBgClass =
    palette === "monochrome"
      ? "bg-[var(--train-fill)] forced-colors:bg-[Highlight]"
      : "";

  const defaultTopLabel =
    topLabel ??
    (carriageCount
      ? `Whole train · ${carriageCount} coaches`
      : "Whole train");

  const renderDirectionRow = () =>
    resolvedShowDirection ? (
      <div className="flex h-3 items-center justify-between font-mono text-[10px] leading-none text-[var(--text-muted)]">
        <span>← Front</span>
        <span>Rear →</span>
      </div>
    ) : null;

  // Empty / cancelled whole-train state
  if (isCancelled || (!hasCoaches && overallPct == null)) {
    const fallbackLabel = isCancelled
      ? "Cancelled"
      : carriageCount
        ? `${carriageCount} carriages · no crowding data`
        : "No crowding data";
    const resolvedAria =
      ariaLabel ?? (isCancelled ? "Cancelled train" : fallbackLabel);

    if (isCancelled) {
      return (
        <div className={stackGap} role="img" aria-label={resolvedAria}>
          <div className={`relative ${trackPb}`}>
            <div
              className={`w-full ${wholeShape} ${borderWidth} border-[var(--signal-crimson)] forced-colors:border-[CanvasText] ${isXs ? "h-5" : "h-6"}`}
              style={getCancelledHatchStyle(1.5)}
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--signal-crimson)]/40"
              aria-hidden="true"
            />
          </div>
          {footerLabel != null ? (
            <div className="flex h-4 items-center justify-center truncate pt-0.5 text-center font-mono text-xs leading-none text-[var(--signal-crimson)]">
              {footerLabel}
            </div>
          ) : null}
        </div>
      );
    }

    return (
      <div className={stackGap} role="img" aria-label={resolvedAria}>
        {renderDirectionRow()}

        {resolvedShowCoachLabels ? (
          <div className="flex h-3.5 items-center justify-center truncate font-mono text-[10px] leading-none text-[var(--text-muted)]">
            {defaultTopLabel}
          </div>
        ) : null}

        <div className={`relative ${trackPb}`}>
          <div
            className={`w-full ${wholeShape} ${borderWidth} border-[var(--crowd-nodata-border)] bg-[var(--crowd-nodata-bg)] forced-colors:border-[GrayText] ${boxHeight}`}
            aria-hidden="true"
          />
          <div
            className={`pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] ${trackLineClass}`}
            aria-hidden="true"
          />
        </div>

        {isXs ? (
          <div className="flex h-3 items-center justify-center truncate font-mono text-[10px] leading-none text-[var(--text-muted)]">
            {footerLabel ??
              (carriageCount
                ? `${carriageCount} coaches · no data`
                : "No crowding data")}
          </div>
        ) : footerLabel != null ? (
          <div className="flex h-4 items-center justify-center truncate pt-0.5 text-center font-mono text-xs leading-none text-[var(--text-muted)]">
            {footerLabel}
          </div>
        ) : (
          <div className="flex h-4 items-center truncate pt-0.5 font-mono text-[11px] leading-none text-[var(--text-muted)]">
            {fallbackLabel}
          </div>
        )}
      </div>
    );
  }

  // Whole-train filled state
  if (!hasCoaches && overallPct != null) {
    const clamped = Math.max(0, Math.min(100, overallPct));
    const tone = getCapacityTone(clamped);
    const typicalClamped =
      !isTypical && typicalOverallPct != null
        ? Math.max(0, Math.min(100, typicalOverallPct))
        : null;
    const resolvedAria =
      ariaLabel ??
      (palette === "capacity"
        ? `Whole train ${clamped}% full, ${tone.label}`
        : `Whole train ${clamped}%${isTypical ? " usual" : " live"}${typicalClamped != null ? `, usually ${typicalClamped}%` : ""}`);

    return (
      <div className={stackGap} role="img" aria-label={resolvedAria}>
        {renderDirectionRow()}

        {resolvedShowCoachLabels ? (
          <div className="flex h-3.5 items-center justify-center truncate font-mono text-[10px] leading-none text-[var(--text-muted)]">
            {defaultTopLabel}
          </div>
        ) : null}

        <div className={`relative ${trackPb}`}>
          <div
            className={`relative flex w-full items-end overflow-hidden ${wholeShape} ${borderWidth} ${borderColor} ${emptyBg} ${boxHeight}`}
          >
            <div
              className={`w-full transition-[height] duration-200 ${fillBgClass}`}
              style={{
                height:
                  clamped === 0 ? "0%" : `${Math.max(minFillPct, clamped)}%`,
                ...(palette === "capacity"
                  ? {
                      backgroundColor: tone.barVar,
                      forcedColorAdjust: "none" as const,
                    }
                  : palette === "past"
                    ? getPastCapacityStyle(clamped)
                    : palette === "typical"
                      ? getTypicalCapacityStyle(clamped, 2.5)
                      : {}),
              }}
            />
            {palette !== "past" &&
            palette !== "typical" &&
            typicalClamped != null &&
            typicalClamped >= 6 ? (
              <div
                className={`pointer-events-none absolute inset-x-0 border-t border-dashed ${
                  clamped >= typicalClamped
                    ? "border-[var(--train-empty)]/85"
                    : "border-[var(--train-ink)]/55"
                }`}
                style={{ bottom: `${typicalClamped}%` }}
              />
            ) : null}
          </div>
          <div
            className={`pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] ${trackLineClass}`}
            aria-hidden="true"
          />
        </div>

        {isXs ? (
          <div className="flex h-3 items-center truncate font-mono text-[10px] leading-none text-[var(--text-muted)]">
            {footerLabel ??
              (carriageCount
                ? `${carriageCount} coaches · whole train`
                : "Whole train")}
          </div>
        ) : footerLabel != null ? (
          <div className="flex h-4 items-center justify-center truncate pt-0.5 text-center font-mono text-xs leading-none text-[var(--text-muted)]">
            {footerLabel}
          </div>
        ) : palette === "capacity" ? (
          <div className="flex h-4 items-center justify-center gap-1.5 pt-0.5 font-mono text-xs leading-none tabular-nums">
            <span className="font-semibold text-[var(--text-primary)]">
              {pctPrefix ? `${pctPrefix} ` : ""}
              {clamped}%
            </span>
            <span
              className="font-sans text-[11px] font-medium"
              style={{ color: tone.textVar }}
            >
              · {tone.label}
            </span>
          </div>
        ) : palette === "past" || palette === "typical" ? (
          <div className="flex h-4 items-center justify-center pt-0.5 text-center font-mono text-xs font-semibold leading-none tabular-nums text-[var(--text-muted)]">
            {pctPrefix ? `${pctPrefix} ` : palette === "typical" ? "~" : ""}
            {clamped}%
          </div>
        ) : (
          <div className="flex h-4 items-center gap-2 pt-0.5 font-mono text-[11px] leading-none tabular-nums">
            <span className="font-semibold text-[var(--text-primary)]">
              {pctPrefix ? `${pctPrefix} ` : ""}
              {clamped}%
            </span>
            <span className="text-[var(--text-muted)]">
              {isTypical ? (
                "usual"
              ) : (
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                    aria-hidden="true"
                  />
                  <span className="font-medium text-[var(--live-ink)]">
                    live
                  </span>
                  {typicalClamped != null ? (
                    <span className="text-[var(--text-muted)]">
                      · usual {typicalClamped}%
                    </span>
                  ) : null}
                </span>
              )}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Per-carriage segmented silhouette (supports both filled and empty/null coaches)
  const gridStyle = {
    gridTemplateColumns: isWide
      ? `repeat(${coaches.length}, minmax(34px, 1fr))`
      : `repeat(${coaches.length}, minmax(0, 1fr))`,
  };
  const showPercentSign = !isXs || coaches.length <= 6;
  const coachAriaSummary = coaches
    .map((c) =>
      c.loadingPct != null
        ? `Coach ${c.coachNumber} ${Math.max(0, Math.min(100, c.loadingPct))}%`
        : `Coach ${c.coachNumber} no data`,
    )
    .join(", ");
  const resolvedAria = ariaLabel
    ? `${ariaLabel}: ${coachAriaSummary}`
    : overallPct != null
      ? `${coaches.length} carriages, ${overallPct}% overall: ${coachAriaSummary}`
      : `${coaches.length} carriages: ${coachAriaSummary}`;

  const innerTrain = (
    <div
      aria-hidden="true"
      className={
        isWide ? `min-w-max ${stackGap}` : `w-full ${stackGap}`
      }
    >
      {renderDirectionRow()}

      {/* Coach labels */}
      {resolvedShowCoachLabels ? (
        <div
          className={`grid h-3.5 items-center ${gapClass}`}
          style={gridStyle}
        >
          {coaches.map((c, idx) => {
            const isFirstClass =
              palette !== "monochrome" &&
              Boolean(
                c.coachClass && c.coachClass.toLowerCase().includes("first"),
              );
            return (
              <span
                key={`lbl-${c.coachNumber}-${idx}`}
                className="truncate text-center font-mono text-[10px] leading-none text-[var(--text-muted)]"
              >
                {c.coachNumber}
                {isFirstClass ? " · 1st" : ""}
              </span>
            );
          })}
        </div>
      ) : null}

      {/* Train silhouette sitting on track */}
      <div className={`relative ${trackPb}`}>
        <div className={`grid items-end ${gapClass}`} style={gridStyle}>
          {coaches.map((c, idx) => {
            const hasReading = c.loadingPct != null;
            const clamped = hasReading
              ? Math.max(0, Math.min(100, c.loadingPct!))
              : 0;
            const tone = hasReading ? getCapacityTone(clamped) : null;
            const typicalClamped =
              hasReading && !isTypical && c.typicalPct != null
                ? Math.max(0, Math.min(100, c.typicalPct))
                : null;
            const isSingle = coaches.length === 1;
            const isFirst = idx === 0;
            const isLast = idx === coaches.length - 1 && coaches.length > 1;
            const shapeClass = isSingle
              ? wholeShape
              : isFirst
                ? firstShape
                : isLast
                  ? lastShape
                  : midShape;
            const isFirstClass =
              c.coachClass && c.coachClass.toLowerCase().includes("first");
            const hasAccToilet =
              c.toiletType && c.toiletType.toLowerCase().includes("access");

            const titleText = !hasReading
              ? `Coach ${c.coachNumber}: no reading${tooltipSuffix ? ` ${tooltipSuffix}` : ""}`
              : (palette === "capacity" || palette === "past" || palette === "typical") && tone
                ? `Coach ${c.coachNumber}: ${clamped}% (${tone.label})${tooltipSuffix ? ` ${tooltipSuffix}` : ""}`
                : `Coach ${c.coachNumber}: ${c.loadingPct}%${
                    isTypical
                      ? " usual"
                      : c.typicalPct != null
                        ? ` live (usual ${c.typicalPct}%)`
                        : " live"
                  }${isFirstClass ? " · First Class" : ""}${
                    hasAccToilet ? " · Accessible WC" : ""
                  }${tooltipSuffix ? ` ${tooltipSuffix}` : ""}`;

            const coachBoxStyleClass = hasReading
              ? `${borderWidth} ${borderColor} ${emptyBg}`
              : `${borderWidth} border-[var(--crowd-nodata-border)] bg-[var(--crowd-nodata-bg)] forced-colors:border-[GrayText]`;

            return (
              <div
                key={`car-${c.coachNumber}-${idx}`}
                className="relative min-w-0"
                title={titleText}
              >
                <div
                  className={`relative flex w-full items-end overflow-hidden ${coachBoxStyleClass} ${shapeClass} ${boxHeight}`}
                >
                  {hasReading ? (
                    <div
                      className={`w-full transition-[height] duration-200 ${fillBgClass}`}
                      style={{
                        height:
                          clamped === 0
                            ? "0%"
                            : `${Math.max(minFillPct, clamped)}%`,
                        ...(palette === "capacity" && tone
                          ? {
                              backgroundColor: tone.barVar,
                              forcedColorAdjust: "none" as const,
                            }
                          : palette === "past"
                            ? getPastCapacityStyle(clamped)
                            : palette === "typical"
                              ? getTypicalCapacityStyle(clamped, 2.5)
                              : {}),
                      }}
                    />
                  ) : null}
                  {palette !== "past" &&
                  palette !== "typical" &&
                  typicalClamped != null &&
                  typicalClamped >= 6 ? (
                    <div
                      className={`pointer-events-none absolute inset-x-0 border-t border-dashed ${
                        clamped >= typicalClamped
                          ? "border-[var(--train-empty)]/85"
                          : "border-[var(--train-ink)]/55"
                      }`}
                      style={{ bottom: `${typicalClamped}%` }}
                    />
                  ) : null}
                </div>
                {!isXs && idx < coaches.length - 1 ? (
                  <span
                    className={`pointer-events-none absolute -right-[4px] top-1/2 h-[3px] w-[4px] -translate-y-1/2 ${couplerBg}`}
                    aria-hidden="true"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] ${trackLineClass}`}
          aria-hidden="true"
        />
      </div>

      {/* Exact numeric percentage per carriage (or footerLabel override) */}
      {isXs ? (
        footerLabel != null ? (
          <div className="flex h-3 items-center justify-center truncate font-mono text-[10px] leading-none text-[var(--text-muted)]">
            {footerLabel}
          </div>
        ) : (
          <div className={`grid h-3 items-center ${gapClass}`} style={gridStyle}>
            {coaches.map((c, idx) => {
              const hasReading = c.loadingPct != null;
              const clamped = hasReading
                ? Math.max(0, Math.min(100, c.loadingPct!))
                : 0;
              return (
                <span
                  key={`pct-${c.coachNumber}-${idx}`}
                  className="truncate text-center font-mono text-[9px] leading-none tabular-nums text-[var(--text-muted)]"
                >
                  {hasReading ? (showPercentSign ? `${clamped}%` : clamped) : "—"}
                </span>
              );
            })}
          </div>
        )
      ) : footerLabel != null ? (
        <div className="flex h-4 items-center justify-center truncate pt-0.5 text-center font-mono text-xs leading-none text-[var(--text-muted)]">
          {footerLabel}
        </div>
      ) : (
        <div
          className={`grid h-4 items-center pt-0.5 ${gapClass}`}
          style={gridStyle}
        >
          {coaches.map((c, idx) => {
            const hasReading = c.loadingPct != null;
            const clamped = hasReading
              ? Math.max(0, Math.min(100, c.loadingPct!))
              : 0;
            const numColor =
              !hasReading || palette === "past" || palette === "typical"
                ? "text-[var(--text-muted)]"
                : "text-[var(--text-primary)]";
            const fontSize =
              palette === "monochrome" ? "text-[11px]" : "text-xs";
            return (
              <span
                key={`pct-${c.coachNumber}-${idx}`}
                className={`text-center font-mono ${fontSize} font-semibold leading-none tabular-nums ${numColor}`}
              >
                {hasReading ? `${clamped}%` : "—"}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );

  return isWide ? (
    <div
      tabIndex={0}
      role="region"
      aria-label={resolvedAria}
      className="no-scrollbar overflow-x-auto"
    >
      {innerTrain}
    </div>
  ) : (
    <div role="img" aria-label={resolvedAria}>
      {innerTrain}
    </div>
  );
}
