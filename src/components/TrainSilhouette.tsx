import type { CoachCrowdingPoint } from "@/lib/queries/crowding";

/**
 * Monochrome UK platform-screen train/carriage capacity silhouette.
 * Carriage fills use `--train-fill` (slightly distinct cool steel-slate/silver)
 * inside `--train-border` structure to avoid the "green = empty" traffic-light
 * conflict; `--live-ink` is reserved for the explicit live indicator dot/status text.
 */
export function TrainSilhouette({
  coaches,
  overallPct,
  typicalOverallPct = null,
  carriageCount = null,
  isTypical = false,
  isCancelled = false,
  size = "md",
  showDirection = true,
}: {
  coaches: CoachCrowdingPoint[];
  overallPct: number | null;
  typicalOverallPct?: number | null;
  carriageCount?: number | null;
  isTypical?: boolean;
  isCancelled?: boolean;
  size?: "sm" | "md";
  showDirection?: boolean;
}) {
  const boxHeight = size === "sm" ? "h-8 sm:h-9" : "h-10 sm:h-11";
  const fillBg = "bg-[var(--train-fill)] forced-colors:bg-[Highlight]";
  const pctText = "text-[var(--text-primary)]";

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

  // Whole-train fallback
  if (coaches.length === 0 && overallPct != null) {
    const clamped = Math.max(0, Math.min(100, overallPct));
    const typicalClamped =
      !isTypical && typicalOverallPct != null
        ? Math.max(0, Math.min(100, typicalOverallPct))
        : null;

    return (
      <div className="space-y-1.5">
        <div
          className="relative pb-[3px]"
          role="img"
          aria-label={`Whole train ${clamped}%${isTypical ? " usual" : " live"}${typicalClamped != null ? `, usually ${typicalClamped}%` : ""}`}
        >
          <div
            className={`relative flex w-full items-end overflow-hidden rounded-tl-[18px] rounded-bl-[3px] rounded-tr-[8px] rounded-br-[3px] border-[1.5px] border-[var(--train-border)] bg-[var(--train-empty)] ${boxHeight}`}
          >
            <div
              className={`w-full transition-[height] duration-200 ${fillBg}`}
              style={{
                height: clamped === 0 ? "0%" : `${Math.max(3, clamped)}%`,
              }}
            />
            {typicalClamped != null && typicalClamped >= 6 ? (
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
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--train-border)]/35"
            aria-hidden="true"
          />
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className={`font-semibold ${pctText}`}>{clamped}%</span>
          <span className="text-[var(--text-muted)]">
            {isTypical ? (
              "usual"
            ) : (
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                  aria-hidden="true"
                />
                <span className="font-medium text-[var(--live-ink)]">live</span>
                {typicalClamped != null ? (
                  <span className="text-[var(--text-muted)]">
                    · usual {typicalClamped}%
                  </span>
                ) : null}
              </span>
            )}
          </span>
        </div>
      </div>
    );
  }

  // Per-carriage segmented silhouette
  const isWide = coaches.length > 10;
  const gridStyle = {
    gridTemplateColumns: isWide
      ? `repeat(${coaches.length}, minmax(32px, 1fr))`
      : `repeat(${coaches.length}, minmax(0, 1fr))`,
  };

  const innerTrain = (
    <div className={isWide ? "min-w-max space-y-1" : "w-full space-y-1"}>
      {showDirection && coaches.length > 1 ? (
        <div className="flex items-center justify-between font-mono text-[9px] leading-none text-[var(--text-muted)]">
          <span>← Front</span>
          <span>Rear →</span>
        </div>
      ) : null}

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
                ? " usual"
                : c.typicalPct != null
                  ? ` live (usual ${c.typicalPct}%)`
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
                  <div
                    className={`w-full transition-[height] duration-200 ${fillBg}`}
                    style={{
                      height: clamped === 0 ? "0%" : `${Math.max(3, clamped)}%`,
                    }}
                  />
                  {typicalClamped != null && typicalClamped >= 6 ? (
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
            className={`text-center font-mono text-[11px] font-semibold leading-none tabular-nums ${pctText}`}
          >
            {c.loadingPct}%
          </span>
        ))}
      </div>
    </div>
  );

  return (
    <div aria-label={`All ${coaches.length} carriages crowding`}>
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
