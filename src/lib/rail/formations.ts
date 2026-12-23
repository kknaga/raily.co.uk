export interface DailyFormationBucket {
  runs: number;
  seatRuns: number;
  sumSeats: number;
  modeSeats: number | null;
}

export type DailyFormationCountsMap = Record<string, DailyFormationBucket>;

export interface ObservedFormation {
  carriages: number;
  seats: number | null;
  runs: number;
  sharePct: number;
}

export interface FormationSummary {
  formations: ObservedFormation[];
  primaryCarriages: number | null;
  primarySeats: number | null;
  minCarriages: number | null;
  maxCarriages: number | null;
  totalFormationRuns: number;
}

interface MergedFormationBucket {
  carriages: number;
  runs: number;
  seatRuns: number;
  sumSeats: number;
  modeSeatWeights: Map<number, number>;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function toFiniteNonNegInt(val: unknown): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

function pickRepresentativeSeats(bucket: MergedFormationBucket): number | null {
  if (bucket.modeSeatWeights.size > 0) {
    let bestSeats: number | null = null;
    let bestWeight = -1;
    for (const [seats, weight] of bucket.modeSeatWeights.entries()) {
      if (
        weight > bestWeight ||
        (weight === bestWeight && (bestSeats == null || seats > bestSeats))
      ) {
        bestWeight = weight;
        bestSeats = seats;
      }
    }
    if (bestSeats != null && bestSeats > 0) {
      return bestSeats;
    }
  }
  if (bucket.seatRuns > 0 && bucket.sumSeats > 0) {
    return Math.round(bucket.sumSeats / bucket.seatRuns);
  }
  return null;
}

/**
 * Merges daily `formation_counts` maps across a time window into distinct
 * real operating formations, filtering out rare upstream data glitches so
 * multi-length fleets (e.g. 9-car and 11-car Class 390s) are never averaged
 * into non-existent configurations.
 */
export function summarizeObservedFormations(
  dailyMaps: ReadonlyArray<DailyFormationCountsMap | null | undefined>,
  fallback?: { avgCarriages?: number | null; avgSeats?: number | null },
): FormationSummary {
  const merged = new Map<number, MergedFormationBucket>();

  for (const map of dailyMaps) {
    if (!isPlainRecord(map)) continue;
    for (const [rawCarriages, rawBucket] of Object.entries(map)) {
      const carriages = Number.parseInt(rawCarriages, 10);
      if (!Number.isInteger(carriages) || carriages < 1) continue;
      if (!isPlainRecord(rawBucket)) continue;

      const runs = toFiniteNonNegInt(rawBucket.runs);
      if (runs <= 0) continue;

      const seatRuns = toFiniteNonNegInt(rawBucket.seatRuns);
      const sumSeats = toFiniteNonNegInt(rawBucket.sumSeats);
      const rawModeSeats = rawBucket.modeSeats;
      const modeSeats =
        rawModeSeats != null && Number.isFinite(Number(rawModeSeats)) && Number(rawModeSeats) > 0
          ? Math.round(Number(rawModeSeats))
          : null;

      let bucket = merged.get(carriages);
      if (!bucket) {
        bucket = {
          carriages,
          runs: 0,
          seatRuns: 0,
          sumSeats: 0,
          modeSeatWeights: new Map<number, number>(),
        };
        merged.set(carriages, bucket);
      }

      bucket.runs += runs;
      bucket.seatRuns += seatRuns;
      bucket.sumSeats += sumSeats;
      if (modeSeats != null) {
        const weight = seatRuns > 0 ? seatRuns : runs;
        bucket.modeSeatWeights.set(
          modeSeats,
          (bucket.modeSeatWeights.get(modeSeats) ?? 0) + weight,
        );
      }
    }
  }

  const allBuckets = Array.from(merged.values());
  const totalFormationRuns = allBuckets.reduce((acc, b) => acc + b.runs, 0);

  if (totalFormationRuns === 0) {
    if (
      fallback?.avgCarriages != null &&
      Number.isInteger(fallback.avgCarriages) &&
      fallback.avgCarriages >= 1
    ) {
      const seats =
        fallback.avgSeats != null && fallback.avgSeats > 0
          ? Math.round(fallback.avgSeats)
          : null;
      return {
        formations: [
          {
            carriages: fallback.avgCarriages,
            seats,
            runs: 0,
            sharePct: 100,
          },
        ],
        primaryCarriages: fallback.avgCarriages,
        primarySeats: seats,
        minCarriages: fallback.avgCarriages,
        maxCarriages: fallback.avgCarriages,
        totalFormationRuns: 0,
      };
    }

    return {
      formations: [],
      primaryCarriages: null,
      primarySeats: null,
      minCarriages: null,
      maxCarriages: null,
      totalFormationRuns: 0,
    };
  }

  let primaryBucket = allBuckets[0];
  for (const b of allBuckets) {
    if (
      b.runs > primaryBucket.runs ||
      (b.runs === primaryBucket.runs && b.carriages > primaryBucket.carriages)
    ) {
      primaryBucket = b;
    }
  }

  const keptBuckets = allBuckets
    .filter((b) => {
      if (b.carriages === primaryBucket.carriages) return true;
      const sharePct = (b.runs / totalFormationRuns) * 100;
      return sharePct >= 5 && (totalFormationRuns < 10 || b.runs >= 2);
    })
    .sort((a, b) => a.carriages - b.carriages);

  const formations: ObservedFormation[] = keptBuckets.map((b) => ({
    carriages: b.carriages,
    seats: pickRepresentativeSeats(b),
    runs: b.runs,
    sharePct: Math.round((b.runs / totalFormationRuns) * 100),
  }));

  let maxConfirmedSeats = 0;
  for (const f of formations) {
    if (f.seats != null && f.seats > 0) {
      // Allow legitimate 2x5-car coupled IETs (536 seats) alongside 9-car units
      // (627-647 seats) while suppressing genuine partial-unit inversions.
      if (f.seats < Math.round(maxConfirmedSeats * 0.75)) {
        f.seats = null;
      } else {
        maxConfirmedSeats = Math.max(maxConfirmedSeats, f.seats);
      }
    }
  }

  const primarySeats =
    formations.find((f) => f.carriages === primaryBucket.carriages)?.seats ??
    null;

  return {
    formations,
    primaryCarriages: primaryBucket.carriages,
    primarySeats,
    minCarriages: formations[0]?.carriages ?? null,
    maxCarriages: formations[formations.length - 1]?.carriages ?? null,
    totalFormationRuns,
  };
}

export function formatFormationHeadline(
  formations: ReadonlyArray<ObservedFormation>,
): string {
  if (formations.length === 0) return "-";
  if (formations.length === 1) {
    const c = formations[0].carriages;
    return `${c} ${c === 1 ? "carriage" : "carriages"}`;
  }
  if (formations.length === 2) {
    return `${formations[0].carriages} or ${formations[1].carriages} carriages`;
  }
  if (formations.length === 3) {
    return `${formations[0].carriages}, ${formations[1].carriages} or ${formations[2].carriages} carriages`;
  }
  return `${formations[0].carriages}–${formations[formations.length - 1].carriages} carriages`;
}

export function formatFormationSeats(
  formations: ReadonlyArray<ObservedFormation>,
): string | null {
  const seatsList = formations
    .map((f) => f.seats)
    .filter((s): s is number => s != null && s > 0);
  if (seatsList.length === 0) return null;
  if (seatsList.length === 1) {
    return `${seatsList[0].toLocaleString("en-GB")} seats`;
  }
  if (seatsList.length === 2) {
    if (seatsList[0] === seatsList[1]) {
      return `${seatsList[0].toLocaleString("en-GB")} seats`;
    }
    return `${seatsList[0].toLocaleString("en-GB")} / ${seatsList[1].toLocaleString("en-GB")} seats`;
  }
  const minS = Math.min(...seatsList);
  const maxS = Math.max(...seatsList);
  if (minS === maxS) {
    return `${minS.toLocaleString("en-GB")} seats`;
  }
  return `${minS.toLocaleString("en-GB")}–${maxS.toLocaleString("en-GB")} seats`;
}

export function formatFormationBreakdown(
  formations: ReadonlyArray<ObservedFormation>,
): string | null {
  if (formations.length === 0) return null;
  if (formations.length === 1) {
    const f = formations[0];
    return f.seats != null && f.seats > 0
      ? `${f.seats.toLocaleString("en-GB")} seats`
      : null;
  }
  return formations
    .slice(0, 4)
    .map((f) => {
      const seatsPart =
        f.seats != null && f.seats > 0
          ? `${f.seats.toLocaleString("en-GB")} seats`
          : "seats n/a";
      const sharePart = f.runs > 0 ? ` (${f.sharePct}%)` : "";
      return `${f.carriages}-car: ${seatsPart}${sharePart}`;
    })
    .join(" · ");
}
