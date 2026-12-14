import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOperatorEditorial,
  buildRouteEditorial,
  buildTrainClassEditorial,
} from "./editorial";
import { resolveOperator } from "./operators";

test("buildRouteEditorial produces two informative paragraphs for active routes", () => {
  const op = resolveOperator("SW");
  const paragraphs = buildRouteEditorial(
    {
      route: {
        id: 1,
        slug: "woking-to-london-waterloo",
        originTiploc: "WOKING",
        destTiploc: "WATRLMN",
        originName: "Woking",
        destName: "London Waterloo",
        originCrs: "WOK",
        destCrs: "WAT",
        isCircular: false,
      },
      reverseRouteSlug: "london-waterloo-to-woking",
      primaryOperator: op,
      scheduleDate: "2026-12-14",
      todayUk: "2026-12-14",
      nowIso: "2026-12-14T12:00:00Z",
      latestActiveDate: "2026-12-14",
      scheduleSource: "live",
      cadence: {
        totalTrips: 42,
        activeTrips: 40,
        firstDepartureIso: null,
        lastDepartureIso: null,
        medianIntervalMin: 15,
        trainsPerHour: 4,
        cadenceLabel: "Every 15 mins",
        spanLabel: "05:30–23:45",
      },
      summary: {
        totalRuns: 300,
        evaluatedRuns: 290,
        onTime1mPct: 68.5,
        onTime3mPct: 84.2,
        onTime5mPct: 91.0,
        ppmPct: 90.3,
        avgDelayMin: 2.1,
        maxDelayMin: 24,
        cancelledRuns: 3,
        partCancelledRuns: 2,
        cancelRatePct: 1.4,
        dr15Runs: 10,
        dr30Runs: 2,
        dr60Runs: 0,
        drEligibleRuns: 13,
        delayRepayRatePct: 4.5,
        avgDurationMin: 28,
        avgScheduledDurationMin: 27,
        avgCarriages: 8,
        avgSeats: 512,
        commonClasses: ["Class 450", "Class 444"],
      },
      topReasons: [
        {
          kind: "late",
          code: 101,
          description: "Signalling problem",
          occurrences: 12,
          sharePct: 40,
        },
      ],
      recentRuns: [],
    },
    "7d",
  );

  assert.equal(paragraphs.length, 2);
  assert.match(paragraphs[0], /Woking to London Waterloo/);
  assert.match(paragraphs[0], /90\.3% PPM/);
  assert.match(paragraphs[1], /Class 450 and Class 444/);
  assert.match(paragraphs[1], /Signalling problem/);
});

test("buildOperatorEditorial handles evaluated runs and empty runs", () => {
  const op = resolveOperator("GW");
  const paragraphs = buildOperatorEditorial(
    {
      operator: op,
      summary: {
        totalRuns: 1000,
        evaluatedRuns: 950,
        onTime1mPct: 60,
        onTime3mPct: 78,
        onTime5mPct: 85,
        ppmPct: 88.2,
        avgDelayMin: 3.4,
        maxDelayMin: 45,
        cancelledRuns: 12,
        partCancelledRuns: 6,
        cancelRatePct: 1.6,
        dr15Runs: 40,
        dr30Runs: 15,
        dr60Runs: 3,
        drEligibleRuns: 70,
        loadingReportedRuns: 0,
        avgLoadingPct: null,
      },
      topDelayedRoutes: [],
      topPunctualRoutes: [],
      reasons: [],
    },
    "30d",
  );

  assert.equal(paragraphs.length, 2);
  assert.match(paragraphs[0], /Great Western Railway/);
  assert.match(paragraphs[1], /70 concluded GWR services qualified/);
});

test("buildTrainClassEditorial describes fleet formations and routes", () => {
  const op = resolveOperator("SE");
  const paragraphs = buildTrainClassEditorial(
    {
      trainClass: "Class 376",
      slug: "class-376",
      fleetIds: ["376001"],
      operators: [op],
      summary: {
        totalRuns: 500,
        evaluatedRuns: 480,
        onTime3mPct: 86.1,
        ppmPct: 91.4,
        avgDelayMin: 1.8,
        cancelledRuns: 4,
        partCancelledRuns: 2,
        cancelRatePct: 1.0,
        dr15Runs: 12,
        avgCarriages: 5,
        maxCarriages: 10,
        avgSeats: 224,
        maxSeats: 448,
        formations: [
          {
            carriages: 5,
            seats: 224,
            runs: 300,
            sharePct: 60,
          },
          {
            carriages: 10,
            seats: 448,
            runs: 200,
            sharePct: 40,
          },
        ],
        primaryCarriages: 5,
        primarySeats: 224,
        totalDefects: 0,
        runsWithDefects: 0,
      },
      topRoutes: [],
      recentRuns: [],
      recentDefects: [],
    },
    "30d",
  );

  assert.equal(paragraphs.length, 2);
  assert.match(paragraphs[0], /Class 376/);
  assert.match(paragraphs[0], /91\.4% PPM/);
  assert.match(paragraphs[1], /Network Rail Consist allocations/);
});
