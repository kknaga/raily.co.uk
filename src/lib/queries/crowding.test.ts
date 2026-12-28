import assert from "node:assert/strict";
import test from "node:test";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  aggregateRollupSlotMap,
  buildCorridorSlug,
  buildMonthRangeBounds,
  collectMatchedSlotScope,
  computeHistoryHeadline,
  computeLiveAdjustedBoarding,
  mapHubOperatorSnapshotRows,
  pickPreferredStationProfileSource,
  resolveCorridorFromSlug,
  selectDiversePreviewTrains,
  type RollupSlotRow,
} from "./crowding";

test("buildCorridorSlug and resolveCorridorFromSlug round-trip commuter corridors", () => {
  const slug = buildCorridorSlug("Southall", "London Liverpool Street");
  assert.equal(slug, "southall-to-london-liverpool-street");

  const resolved = resolveCorridorFromSlug(slug);
  assert.ok(resolved);
  assert.equal(resolved.from.crs, "STL");
  assert.equal(resolved.to.crs, "LST");

  const crsResolved = resolveCorridorFromSlug("STL-to-LST");
  assert.ok(crsResolved);
  assert.equal(crsResolved.from.crs, "STL");
  assert.equal(crsResolved.to.crs, "LST");

  assert.equal(resolveCorridorFromSlug("southall-to-southall"), null);
  assert.equal(resolveCorridorFromSlug("invalid-slug"), null);
});

test("aggregateRollupSlotMap preserves per-carriage coachAvg even when whole-train coach_count=0 rows appear first", () => {
  const rows: RollupSlotRow[] = [
    // Older whole-train-only row appearing first
    {
      toc_code: "XR",
      dow: 4,
      slot_30m: 16,
      coach_count: 0,
      samples: 10,
      sum_pct: 400,
      coach_labels: null,
      coach_sum_pct: null,
      coach_sample_cnt: null,
    },
    // Same day (dow 4) per-carriage row
    {
      toc_code: "XR",
      dow: 4,
      slot_30m: 16,
      coach_count: 3,
      samples: 2,
      sum_pct: 120,
      coach_labels: ["1", "2", "3"],
      coach_sum_pct: [100, 120, 140],
      coach_sample_cnt: [2, 2, 2],
    },
    // Another weekday in the same dowGroup with whole-train only on Fri, per-carriage on Thu
    {
      toc_code: "SE",
      dow: 4,
      slot_30m: 17,
      coach_count: 0,
      samples: 4,
      sum_pct: 200,
      coach_labels: null,
      coach_sum_pct: null,
      coach_sample_cnt: null,
    },
    {
      toc_code: "SE",
      dow: 3,
      slot_30m: 17,
      coach_count: 2,
      samples: 2,
      sum_pct: 100,
      coach_labels: ["1", "2"],
      coach_sum_pct: [60, 140],
      coach_sample_cnt: [2, 2],
    },
  ];

  const map = aggregateRollupSlotMap(rows, 4);
  const xr = map.get("XR|16");
  assert.ok(xr);
  assert.equal(xr.avgPct, 43); // Math.round(520 / 12)
  assert.deepEqual(xr.labels, ["1", "2", "3"]);
  assert.deepEqual(xr.coachAvg, [50, 60, 70]);

  // Exact dow (4) preferred for avgPct, while dowGroup per-carriage profile is preserved
  const se = map.get("SE|17");
  assert.ok(se);
  assert.equal(se.avgPct, 50);
  assert.deepEqual(se.labels, ["1", "2"]);
  assert.deepEqual(se.coachAvg, [30, 70]);
});

test("collectMatchedSlotScope uses matched departures' actual slot_30m and dow_group", () => {
  // 2026-12-18 05:30:00Z is Friday (dow 4, weekday), slot_30m = 11
  const scope = collectMatchedSlotScope(
    [{ dep_scheduled: "2026-12-18T05:30:00.000Z" }],
    1, // target query was 00:55 UTC (slot 1)
    4,
    "weekday",
  );
  assert.equal(scope.preferredDow, 4);
  const dialect = new PgDialect();
  assert.deepEqual(dialect.sqlToQuery(sql`${scope.slotsSql}`).params, [11]);
  assert.deepEqual(
    dialect.sqlToQuery(sql`${scope.dowGroupsSql}`).params,
    ["weekday"],
  );
});

test("computeLiveAdjustedBoarding shifts Southall expected crowding using upstream Heathrow live delta", () => {
  const { liveNow, expectedAtBoard, peakOnTrip } = computeLiveAdjustedBoarding({
    originName: "Southall",
    isCancelled: false,
    crowdingTier: "live_train",
    overallPct: 24,
    typicalOverallPct: 56,
    weighedAtName: "Hayes & Harlington",
    weighedAtAgoMin: 2,
    liveCoaches: [{ coachNumber: "1", loadingPct: 24 }],
    hasFromDirectLoad: false,
    liveTiploc: "HAYESAH",
    typicalLabels: ["1", "2"],
    typicalCoaches: [50, 62],
    coachMetaMap: new Map(),
    segmentStops: [
      {
        stopSeq: 0,
        tiploc: "HAYESAH",
        crs: "HAY",
        stationName: "Hayes & Harlington",
        scheduledTime: null,
        actualTime: null,
        isCancelled: false,
        loadingPct: 24,
        typicalPct: 12,
        coaches: [{ coachNumber: "1", loadingPct: 24 }],
        typicalCoaches: [{ coachNumber: "1", loadingPct: 12 }],
        isTrainOrigin: true,
        isTrainDest: false,
        isOrigin: false,
        isDest: false,
        isLatestLive: true,
        inUserSegment: false,
      },
      {
        stopSeq: 1,
        tiploc: "STHALL",
        crs: "STL",
        stationName: "Southall",
        scheduledTime: null,
        actualTime: null,
        isCancelled: false,
        loadingPct: null,
        typicalPct: 56,
        coaches: [],
        typicalCoaches: [
          { coachNumber: "1", loadingPct: 50 },
          { coachNumber: "2", loadingPct: 62 },
        ],
        isTrainOrigin: false,
        isTrainDest: false,
        isOrigin: true,
        isDest: false,
        isLatestLive: false,
        inUserSegment: true,
      },
      {
        stopSeq: 2,
        tiploc: "LIVSTLL",
        crs: "LST",
        stationName: "London Liverpool Street",
        scheduledTime: null,
        actualTime: null,
        isCancelled: false,
        loadingPct: null,
        typicalPct: 72,
        coaches: [],
        typicalCoaches: [
          { coachNumber: "1", loadingPct: 68 },
          { coachNumber: "2", loadingPct: 76 },
        ],
        isTrainOrigin: false,
        isTrainDest: true,
        isOrigin: false,
        isDest: true,
        isLatestLive: false,
        inUserSegment: true,
      },
    ],
  });

  assert.ok(liveNow);
  assert.equal(liveNow.isAtOrigin, false);
  assert.equal(liveNow.deltaVsUsual, 12); // 24 - 12

  assert.ok(expectedAtBoard);
  assert.equal(expectedAtBoard.isLiveAdjusted, true);
  assert.equal(expectedAtBoard.adjustmentPct, 9); // Math.round(12 * 0.75)
  assert.equal(expectedAtBoard.pct, 65); // 56 + 9
  assert.deepEqual(
    expectedAtBoard.coaches.map((c) => c.loadingPct),
    [59, 71],
  );

  assert.ok(peakOnTrip);
  assert.equal(peakOnTrip.stationName, "London Liverpool Street");
  assert.equal(peakOnTrip.pct, 81); // 72 + 9
});

test("computeHistoryHeadline finds commute-shift savings and largest station drop-off", () => {
  const headline = computeHistoryHeadline({
    byTimeOfDay: [
      { slot30m: 15, label: "07:30", avgPct: 48 },
      { slot30m: 16, label: "08:00", avgPct: 79 },
      { slot30m: 17, label: "08:30", avgPct: 68 },
    ],
    carriages: [
      { coachNumber: "1", avgPct: 62 },
      { coachNumber: "5", avgPct: 41 },
      { coachNumber: "9", avgPct: 71 },
    ],
    byStation: [
      { stationName: "Southall", avgPct: 54 },
      { stationName: "Bond Street", avgPct: 84 },
      { stationName: "Stratford", avgPct: 42 },
    ],
  });

  assert.ok(headline);
  assert.equal(headline.busiestSlotLabel, "08:00");
  assert.equal(headline.busiestPct, 79);
  assert.deepEqual(headline.commuteShift, {
    shiftLabel: "30m earlier",
    altLabel: "07:30",
    altPct: 48,
    deltaPct: -31,
  });
  assert.deepEqual(headline.quietestCoach, { coachNumber: "5", avgPct: 41 });
  assert.deepEqual(headline.busiestStop, { stationName: "Bond Street", avgPct: 84 });
  assert.deepEqual(headline.biggestDrop, {
    fromName: "Bond Street",
    toName: "Stratford",
    deltaPct: -42,
  });
});

test("buildMonthRangeBounds handles all, 4-digit year, and YYYY-MM month", () => {
  assert.deepEqual(buildMonthRangeBounds("all"), { mode: "all" });
  assert.deepEqual(buildMonthRangeBounds(""), { mode: "all" });
  assert.deepEqual(buildMonthRangeBounds("2025"), {
    mode: "year",
    startMonth: "2025-01",
    endMonth: "2025-12",
  });
  assert.deepEqual(buildMonthRangeBounds("2026-11"), {
    mode: "month",
    exactMonth: "2026-11",
  });
});

test("mapHubOperatorSnapshotRows maps tiers and filters excluded operators", () => {
  const mapped = mapHubOperatorSnapshotRows([
    { tocCode: "XR", stopsWithLoad: 1200, coachSamples: 500, avgPct: 58 },
    { tocCode: "GW", stopsWithLoad: 900, coachSamples: 0, avgPct: 44 },
    { tocCode: "ZZ", stopsWithLoad: 100, coachSamples: 0, avgPct: 20 },
  ]);
  assert.equal(mapped.length, 2);
  assert.equal(mapped[0]?.tocCode, "XR");
  assert.equal(mapped[0]?.tier, "Per-carriage");
  assert.equal(mapped[0]?.stopsWithLoading7d, 1200);
  assert.equal(mapped[0]?.avgPct, 58);
  assert.equal(mapped[1]?.tocCode, "GW");
  assert.equal(mapped[1]?.tier, "Whole-train");
});

test("pickPreferredStationProfileSource falls back from low-peak tfl_baseline to rdm_rollups", () => {
  assert.equal(
    pickPreferredStationProfileSource({
      hasNumbat: true,
      hasTflBaseline: true,
      tflBaselineMaxPct: 12,
      hasRdmRollups: true,
      hasDarwinStops: true,
    }),
    "tfl_numbat",
  );
  // Paddington-like case: raw LU baseline peaks at 12% while RDM rollups exist
  assert.equal(
    pickPreferredStationProfileSource({
      hasNumbat: false,
      hasTflBaseline: true,
      tflBaselineMaxPct: 12,
      hasRdmRollups: true,
      hasDarwinStops: true,
    }),
    "rdm_rollups",
  );
  // High-peak TfL baseline (>=25%) stays preferred when NUMBAT is absent
  assert.equal(
    pickPreferredStationProfileSource({
      hasNumbat: false,
      hasTflBaseline: true,
      tflBaselineMaxPct: 45,
      hasRdmRollups: true,
      hasDarwinStops: false,
    }),
    "tfl_baseline",
  );
  assert.equal(
    pickPreferredStationProfileSource({
      hasNumbat: false,
      hasTflBaseline: false,
      tflBaselineMaxPct: 0,
      hasRdmRollups: false,
      hasDarwinStops: true,
    }),
    "darwin_stops",
  );
});

test("selectDiversePreviewTrains deduplicates corridors, diversifies operators, and flags quietest coach when spread >= 8", () => {
  const base = (
    rid: string,
    tocCode: string,
    originName: string,
    destName: string,
    coachLoads: number[],
  ) => ({
    rid,
    tocCode,
    operatorShortName: tocCode,
    originName,
    destName,
    corridorSlug: buildCorridorSlug(originName, destName),
    depTimeHm: "08:15",
    liveLoadingPct: Math.round(
      coachLoads.reduce((a, b) => a + b, 0) / Math.max(1, coachLoads.length),
    ),
    coachCount: coachLoads.length,
    coaches: coachLoads.map((loadingPct, i) => ({
      coachNumber: String(i + 1),
      loadingPct,
    })),
    weighedAtName: originName,
  });

  const picked = selectDiversePreviewTrains(
    [
      base("1", "XR", "Abbey Wood", "Reading", [72, 48, 30]), // spread 42 -> coach 3 quietest
      base("2", "XR", "Abbey Wood", "Reading", [55, 50, 45]), // duplicate corridor
      base("3", "SE", "London Bridge", "Dartford", [40, 42, 44]), // spread 4 -> null quietest
      base("4", "TL", "Brighton", "Bedford", [80, 60, 50, 40]), // 4 coaches, sorted ahead
      base("5", "GN", "Cambridge", "London King's Cross", [35, 25]), // only 2 coaches
      base("6", "SN", "East Croydon", "London Victoria", [65, 55, 45]),
    ],
    4,
  );

  assert.equal(picked.length, 4);
  assert.deepEqual(
    picked.map((t) => t.rid),
    ["4", "1", "3", "6"],
  );
  assert.deepEqual(picked[0].quietestCoach, {
    coachNumber: "4",
    loadingPct: 40,
  });
  assert.deepEqual(picked[1].quietestCoach, {
    coachNumber: "3",
    loadingPct: 30,
  });
  assert.equal(picked[2].quietestCoach, null);
  assert.deepEqual(selectDiversePreviewTrains([], 4), []);
});
