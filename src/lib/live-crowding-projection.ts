import type {
  LiveCoachReading,
  LiveTripStatus,
  LiveTripStop,
} from "./queries/live-trips";

export interface StopHistoricalInput {
  summaryPct: number | null;
  wholeTrainPct: number | null;
  coaches: LiveCoachReading[];
  sampleCount?: number;
  isDirectionFallback?: boolean;
}

export interface LiveAnchorInput {
  stopIndex: number;
  overallPct: number;
  coaches: LiveCoachReading[];
  timeIso: string | null;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function meanPct(coaches: ReadonlyArray<{ loadingPct: number }>): number {
  if (coaches.length === 0) return 0;
  const total = coaches.reduce((acc, c) => acc + c.loadingPct, 0);
  return total / coaches.length;
}

function computeEffectiveSteps(
  stopsAhead: number,
  deltaMinutes: number | null,
): number {
  const baseSteps = Math.max(1, stopsAhead);
  if (deltaMinutes != null && Number.isFinite(deltaMinutes) && deltaMinutes > 0) {
    return Math.max(baseSteps, 1 + deltaMinutes / 45);
  }
  return baseSteps;
}

/**
 * Exponential distance-decay weight for carrying a live crowding reading
 * forward to an upcoming stop when a direction-verified anchor baseline exists.
 */
export function computeLiveCarryWeight(
  stopsAhead: number,
  deltaMinutes: number | null,
): number {
  const FLOOR = 0.2;
  const SPAN = 0.72;
  const TAU = 5.5;
  const effectiveSteps = computeEffectiveSteps(stopsAhead, deltaMinutes);
  return FLOOR + SPAN * Math.exp(-(Math.max(1, effectiveSteps) - 1) / TAU);
}

/**
 * Stronger decay weight used when the live anchor stop lacks a verified
 * historical baseline.
 */
export function computeNoAnchorWeight(
  stopsAhead: number,
  deltaMinutes: number | null,
): number {
  const effectiveSteps = computeEffectiveSteps(stopsAhead, deltaMinutes);
  return 0.65 * Math.exp(-(Math.max(1, effectiveSteps) - 1) / 3);
}

/**
 * Projects an upcoming stop's crowding percentage by anchoring the historical
 * passenger flow to the train's latest live observation.
 */
export function projectStopLoadPct({
  liveAnchorPct,
  anchorHistPct,
  targetHistPct,
  weight,
  noAnchorWeight,
  isTargetLowConfidence = false,
  isAnchorLowConfidence = false,
}: {
  liveAnchorPct: number;
  anchorHistPct: number | null;
  targetHistPct: number;
  weight: number;
  noAnchorWeight: number;
  isTargetLowConfidence?: boolean;
  isAnchorLowConfidence?: boolean;
}): number {
  const lA = clampPct(liveAnchorPct);
  const hJ = clampPct(targetHistPct);

  // Branch A: Target historical baseline is direction-unverified (Scope 7).
  // Do not treat a sharp apparent drop as a genuine alighting hub.
  if (isTargetLowConfidence) {
    return clampPct(weight * lA + (1 - weight) * hJ);
  }

  // Branch B: Anchor baseline missing or direction-unverified.
  if (
    anchorHistPct == null ||
    !Number.isFinite(anchorHistPct) ||
    isAnchorLowConfidence
  ) {
    return clampPct(noAnchorWeight * lA + (1 - noAnchorWeight) * hJ);
  }

  // Branch C: Direction-verified passenger-flow retention.
  const hA = clampPct(anchorHistPct);
  const delta = lA - hA;
  const C = 40;

  let gamma: number;
  if (hJ >= hA) {
    gamma = 1;
  } else if (lA >= hA) {
    gamma = (hJ + C) / (hA + C);
  } else {
    gamma = hJ / hA;
  }

  return clampPct(hJ + weight * gamma * delta);
}

/**
 * Finds the latest live crowding anchor stop on a live trip, or null if the
 * trip is not actively reporting live crowding.
 */
export function findLiveAnchorOnStops(
  stops: ReadonlyArray<LiveTripStop>,
  tripStatus: LiveTripStatus,
  tripLiveCoaches: ReadonlyArray<LiveCoachReading>,
  tripLiveWholeTrainPct: number | null,
): LiveAnchorInput | null {
  if (tripStatus !== "live") return null;

  for (let i = stops.length - 1; i >= 0; i--) {
    const st = stops[i];
    if (st.isCancelled) continue;
    const coaches = st.liveCoaches ?? [];
    if (coaches.length > 0) {
      return {
        stopIndex: i,
        overallPct: clampPct(meanPct(coaches)),
        coaches: [...coaches],
        timeIso: st.actualTime ?? st.scheduledTime,
      };
    }
    if (st.liveLoadingPct != null && Number.isFinite(st.liveLoadingPct)) {
      return {
        stopIndex: i,
        overallPct: clampPct(st.liveLoadingPct),
        coaches: [],
        timeIso: st.actualTime ?? st.scheduledTime,
      };
    }
  }

  const currentIdx = stops.findIndex((s) => !s.isCancelled && s.isCurrent);
  if (currentIdx >= 0) {
    const cur = stops[currentIdx];
    if (tripLiveCoaches.length > 0) {
      return {
        stopIndex: currentIdx,
        overallPct: clampPct(meanPct(tripLiveCoaches)),
        coaches: [...tripLiveCoaches],
        timeIso: cur.actualTime ?? cur.scheduledTime,
      };
    }
    if (tripLiveWholeTrainPct != null && Number.isFinite(tripLiveWholeTrainPct)) {
      return {
        stopIndex: currentIdx,
        overallPct: clampPct(tripLiveWholeTrainPct),
        coaches: [],
        timeIso: cur.actualTime ?? cur.scheduledTime,
      };
    }
  }

  return null;
}

function normalizeCoachKey(coachNumber: string): string {
  return coachNumber.trim().toUpperCase();
}

function buildCoachLookup<T extends { coachNumber: string }>(
  coaches: ReadonlyArray<T>,
): Map<string, T> {
  const map = new Map<string, T>();
  for (const c of coaches) {
    const key = normalizeCoachKey(c.coachNumber);
    if (key && !map.has(key)) {
      map.set(key, c);
    }
  }
  return map;
}

function matchAnchorCoaches(
  targetCoaches: ReadonlyArray<LiveCoachReading>,
  anchorCoaches: ReadonlyArray<LiveCoachReading>,
): Array<LiveCoachReading | null> | null {
  if (targetCoaches.length === 0 || anchorCoaches.length === 0) return null;

  const anchorByLabel = buildCoachLookup(anchorCoaches);
  const byLabel = targetCoaches.map(
    (c) => anchorByLabel.get(normalizeCoachKey(c.coachNumber)) ?? null,
  );
  if (byLabel.every((m) => m != null)) {
    return byLabel;
  }

  if (targetCoaches.length === anchorCoaches.length) {
    return anchorCoaches.map((c) => c);
  }

  return null;
}

function computeDeltaMinutes(
  anchorTimeIso: string | null,
  stopScheduledTimeIso: string | null,
): number | null {
  if (!anchorTimeIso || !stopScheduledTimeIso) return null;
  const anchorMs = Date.parse(anchorTimeIso);
  const stopMs = Date.parse(stopScheduledTimeIso);
  if (!Number.isFinite(anchorMs) || !Number.isFinite(stopMs)) return null;
  const diffMin = (stopMs - anchorMs) / 60_000;
  return diffMin > 0 ? diffMin : null;
}

/**
 * Enriches calling points without live readings with either live-anchored
 * projections (for upcoming stops on actively live trips) or pure historical
 * baselines.
 */
export function applyLiveCrowdingProjectionToStops(
  stops: ReadonlyArray<LiveTripStop>,
  options: {
    histByStopSeq: ReadonlyMap<number, StopHistoricalInput>;
    tripStatus: LiveTripStatus;
    tripLiveCoaches: ReadonlyArray<LiveCoachReading>;
    tripLiveWholeTrainPct: number | null;
  },
): LiveTripStop[] {
  const { histByStopSeq, tripStatus, tripLiveCoaches, tripLiveWholeTrainPct } =
    options;

  const anchor = findLiveAnchorOnStops(
    stops,
    tripStatus,
    tripLiveCoaches,
    tripLiveWholeTrainPct,
  );
  const anchorHist =
    anchor != null
      ? histByStopSeq.get(stops[anchor.stopIndex].stopSeq) ?? null
      : null;
  const anchorHistPct = anchorHist?.summaryPct ?? null;
  const isAnchorLowConfidence = Boolean(anchorHist?.isDirectionFallback);
  const anchorHistByLabel = anchorHist
    ? buildCoachLookup(anchorHist.coaches)
    : null;

  return stops.map((st, idx) => {
    if (
      st.isCancelled ||
      st.liveLoadingPct != null ||
      (st.liveCoaches && st.liveCoaches.length > 0)
    ) {
      return st;
    }

    const est = histByStopSeq.get(st.stopSeq);
    if (!est) return st;

    const shouldProject =
      anchor != null && idx > anchor.stopIndex && !st.isPassed;

    if (!shouldProject) {
      return {
        ...st,
        historicalLoadingPct: est.summaryPct,
        historicalCoaches: est.coaches,
        historicalBaselinePct: est.summaryPct,
        historicalEstimateSource: "historical",
      };
    }

    let stopsAhead = 0;
    for (let k = anchor.stopIndex + 1; k <= idx; k++) {
      if (!stops[k].isCancelled) stopsAhead += 1;
    }
    stopsAhead = Math.max(1, stopsAhead);

    const deltaMinutes = computeDeltaMinutes(anchor.timeIso, st.scheduledTime);
    const weight = computeLiveCarryWeight(stopsAhead, deltaMinutes);
    const noAnchorWeight = computeNoAnchorWeight(stopsAhead, deltaMinutes);
    const isTargetLowConfidence = Boolean(est.isDirectionFallback);

    // Case 1: Both historical and live anchor have per-carriage data.
    if (est.coaches.length > 0 && anchor.coaches.length > 0) {
      const matchedAnchorCoaches = matchAnchorCoaches(
        est.coaches,
        anchor.coaches,
      );

      if (matchedAnchorCoaches) {
        const sameHistLen =
          anchorHist != null && anchorHist.coaches.length === est.coaches.length;

        const projectedCoaches: LiveCoachReading[] = est.coaches.map(
          (c, cIdx) => {
            const liveCoach = matchedAnchorCoaches[cIdx]!;
            const histCoach =
              anchorHistByLabel?.get(normalizeCoachKey(c.coachNumber)) ??
              (sameHistLen ? anchorHist?.coaches[cIdx] ?? null : null);

            return {
              ...c,
              loadingPct: projectStopLoadPct({
                liveAnchorPct: liveCoach.loadingPct,
                anchorHistPct: histCoach?.loadingPct ?? anchorHistPct,
                targetHistPct: c.loadingPct,
                weight,
                noAnchorWeight,
                isTargetLowConfidence,
                isAnchorLowConfidence,
              }),
            };
          },
        );

        return {
          ...st,
          historicalLoadingPct: clampPct(meanPct(projectedCoaches)),
          historicalCoaches: projectedCoaches,
          historicalBaselinePct: est.summaryPct,
          historicalEstimateSource: "live_projected",
        };
      }

      // Mismatched coach counts (e.g. short-formed train): omit mismatched coach array.
      const projectedScalar =
        est.summaryPct != null
          ? projectStopLoadPct({
              liveAnchorPct: anchor.overallPct,
              anchorHistPct,
              targetHistPct: est.summaryPct,
              weight,
              noAnchorWeight,
              isTargetLowConfidence,
              isAnchorLowConfidence,
            })
          : null;

      return {
        ...st,
        historicalLoadingPct: projectedScalar,
        historicalCoaches: undefined,
        historicalBaselinePct: est.summaryPct,
        historicalEstimateSource: "live_projected",
      };
    }

    // Case 2: Whole-train live reading + per-carriage historical baseline.
    if (est.coaches.length > 0 && anchor.coaches.length === 0) {
      const baseMean = est.summaryPct ?? meanPct(est.coaches);
      const projectedWhole = projectStopLoadPct({
        liveAnchorPct: anchor.overallPct,
        anchorHistPct,
        targetHistPct: baseMean,
        weight,
        noAnchorWeight,
        isTargetLowConfidence,
        isAnchorLowConfidence,
      });

      const adjustedCoaches: LiveCoachReading[] = est.coaches.map((c) => {
        let loadingPct: number;
        if (projectedWhole >= baseMean) {
          loadingPct = clampPct(c.loadingPct + (projectedWhole - baseMean));
        } else if (baseMean > 0) {
          loadingPct = clampPct(c.loadingPct * (projectedWhole / baseMean));
        } else {
          loadingPct = clampPct(projectedWhole);
        }
        return {
          ...c,
          loadingPct,
        };
      });

      return {
        ...st,
        historicalLoadingPct: clampPct(meanPct(adjustedCoaches)),
        historicalCoaches: adjustedCoaches,
        historicalBaselinePct: est.summaryPct,
        historicalEstimateSource: "live_projected",
      };
    }

    // Case 3: Whole-train historical baseline only.
    const projectedScalar =
      est.summaryPct != null
        ? projectStopLoadPct({
            liveAnchorPct: anchor.overallPct,
            anchorHistPct,
            targetHistPct: est.summaryPct,
            weight,
            noAnchorWeight,
            isTargetLowConfidence,
            isAnchorLowConfidence,
          })
        : null;

    return {
      ...st,
      historicalLoadingPct: projectedScalar,
      historicalCoaches: [],
      historicalBaselinePct: est.summaryPct,
      historicalEstimateSource: "live_projected",
    };
  });
}
