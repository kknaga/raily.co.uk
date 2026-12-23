export interface CapacityTone {
  barVar: string;
  pastVar: string;
  tintVar: string;
  textVar: string;
  label: string;
  isCrush: boolean;
}

export const CROWDING_RAMP_GRADIENT =
  "linear-gradient(to right, var(--crowd-quiet) 0%, var(--crowd-quiet) 35%, var(--crowd-moderate) 65%, var(--crowd-busy) 85%, var(--crowd-very-busy) 100%)";

function clampPctInt(pct: number): number {
  if (!Number.isFinite(pct)) return 0;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

function mixOklab(fromVar: string, toVar: string, weightTo: number): string {
  const pctTo = Math.max(0, Math.min(100, Math.round(weightTo * 100)));
  if (pctTo <= 0) return fromVar;
  if (pctTo >= 100) return toVar;
  return `color-mix(in oklab, ${fromVar} ${100 - pctTo}%, ${toVar} ${pctTo}%)`;
}

function interpolateRamp(
  pct: number,
  quietVar: string,
  moderateVar: string,
  busyVar: string,
  veryBusyVar: string,
  crushVar: string,
): string {
  if (pct >= 100) return crushVar;
  if (pct <= 35) return quietVar;
  if (pct <= 65) return mixOklab(quietVar, moderateVar, (pct - 35) / 30);
  if (pct <= 85) return mixOklab(moderateVar, busyVar, (pct - 65) / 20);
  return mixOklab(busyVar, veryBusyVar, (pct - 85) / 14);
}

/**
 * Returns true when a loading percentage reaches the crush-load ceiling (100%+).
 */
export function isCrushLoad(pct: number): boolean {
  return clampPctInt(pct) >= 100;
}

/**
 * Continuous OKLab crowding color tone across the restrained 4-hue heritage palette
 * (rail green -> warm amber -> burnt orange -> signal crimson) plus a distinct 100% crush state.
 */
export function getCapacityTone(pct: number): CapacityTone {
  const clamped = clampPctInt(pct);
  const isCrush = clamped >= 100;

  let textVar = "var(--crowd-quiet)";
  let label = "Seats free";
  if (isCrush) {
    textVar = "var(--crowd-crush)";
    label = "Crush load";
  } else if (clamped >= 85) {
    textVar = "var(--crowd-very-busy)";
    label = "Very crowded";
  } else if (clamped >= 65) {
    textVar = "var(--crowd-busy)";
    label = "Busy";
  } else if (clamped >= 45) {
    textVar = "var(--crowd-moderate)";
    label = "Moderate";
  }

  return {
    barVar: interpolateRamp(
      clamped,
      "var(--crowd-quiet)",
      "var(--crowd-moderate)",
      "var(--crowd-busy)",
      "var(--crowd-very-busy)",
      "var(--crowd-crush)",
    ),
    pastVar: interpolateRamp(
      clamped,
      "var(--crowd-past-quiet)",
      "var(--crowd-past-moderate)",
      "var(--crowd-past-busy)",
      "var(--crowd-past-very-busy)",
      "var(--crowd-past-crush)",
    ),
    tintVar: interpolateRamp(
      clamped,
      "var(--crowd-quiet-tint)",
      "var(--crowd-moderate-tint)",
      "var(--crowd-busy-tint)",
      "var(--crowd-very-busy-tint)",
      "var(--crowd-crush-tint)",
    ),
    textVar,
    label,
    isCrush,
  };
}

export function getLiveCapacityStyle(pct: number) {
  const tone = getCapacityTone(pct);
  return {
    backgroundColor: tone.barVar,
    forcedColorAdjust: "none" as const,
  };
}

export function getPastCapacityStyle(pct: number) {
  const tone = getCapacityTone(pct);
  return {
    backgroundColor: tone.pastVar,
    forcedColorAdjust: "none" as const,
  };
}

export function getTypicalCapacityStyle(
  pct: number,
  stripePx = 2,
  withBorder = false,
) {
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
