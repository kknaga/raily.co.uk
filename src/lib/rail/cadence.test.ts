import assert from "node:assert/strict";
import test from "node:test";
import {
  computeDayCadence,
  formatMinutesUntil,
  formatUkDateShort,
  parseDateParam,
  partitionTripsByNow,
} from "./cadence";

test("computeDayCadence handles regular, hourly, sparse, and empty schedules", () => {
  const regular = [
    "2026-12-02T08:00:00Z",
    "2026-12-02T08:15:00Z",
    "2026-12-02T08:30:00Z",
    "2026-12-02T08:45:00Z",
    "2026-12-02T09:00:00Z",
  ].map((scheduledDeparture) => ({ scheduledDeparture }));

  const regRes = computeDayCadence(regular);
  assert.equal(regRes.totalTrips, 5);
  assert.equal(regRes.activeTrips, 5);
  assert.equal(regRes.medianIntervalMin, 15);
  assert.equal(regRes.cadenceLabel, "Every 15 min");
  assert.equal(regRes.spanLabel, "08:00 – 09:00");
  assert.equal(regRes.trainsPerHour, 5);

  const hourly = [
    "2026-12-02T07:05:00Z",
    "2026-12-02T08:03:00Z",
    "2026-12-02T09:05:00Z",
    "2026-12-02T10:06:00Z",
  ].map((scheduledDeparture) => ({ scheduledDeparture }));
  const hourlyRes = computeDayCadence(hourly);
  assert.equal(hourlyRes.cadenceLabel, "Hourly");

  const sparse = [
    { scheduledDeparture: "2026-12-02T07:00:00Z" },
    { scheduledDeparture: "2026-12-02T18:00:00Z", isCancelled: true },
  ];
  const sparseRes = computeDayCadence(sparse);
  assert.equal(sparseRes.totalTrips, 2);
  assert.equal(sparseRes.activeTrips, 1);
  assert.equal(sparseRes.cadenceLabel, "2 trains/day");

  const empty = computeDayCadence([]);
  assert.equal(empty.totalTrips, 0);
  assert.equal(empty.cadenceLabel, "No scheduled services");
});

test("computeDayCadence ignores extreme split-service gaps when >= 4 gaps exist", () => {
  const trips = [
    "2026-12-02T07:00:00Z",
    "2026-12-02T07:30:00Z",
    "2026-12-02T08:00:00Z",
    "2026-12-02T08:30:00Z",
    // 5-hour midday break
    "2026-12-02T13:30:00Z",
    "2026-12-02T14:00:00Z",
  ].map((scheduledDeparture) => ({ scheduledDeparture }));
  const res = computeDayCadence(trips);
  assert.equal(res.medianIntervalMin, 30);
  assert.equal(res.cadenceLabel, "Every 30 min");
});

test("partitionTripsByNow splits Today around now and handles past/future dates", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const trips = [
    {
      rid: "past-1",
      serviceDate: "2026-12-02",
      scheduledDeparture: "2026-12-02T09:00:00Z",
      status: "completed",
      actualArrival: "2026-12-02T09:30:00Z",
      isCancelled: false,
    },
    {
      rid: "running-1",
      serviceDate: "2026-12-02",
      scheduledDeparture: "2026-12-02T11:50:00Z",
      status: "running",
      actualArrival: null,
      isCancelled: false,
    },
    {
      rid: "past-2",
      serviceDate: "2026-12-02",
      scheduledDeparture: "2026-12-02T11:00:00Z",
      status: "completed",
      actualArrival: "2026-12-02T11:30:00Z",
      isCancelled: false,
    },
    {
      rid: "next-2",
      serviceDate: "2026-12-02",
      scheduledDeparture: "2026-12-02T13:00:00Z",
      status: "scheduled",
      actualArrival: null,
      isCancelled: false,
    },
    {
      rid: "next-1",
      serviceDate: "2026-12-02",
      scheduledDeparture: "2026-12-02T12:15:00Z",
      status: "scheduled",
      actualArrival: null,
      isCancelled: false,
    },
  ];

  const todayPart = partitionTripsByNow(trips, "2026-12-02", now);
  assert.equal(todayPart.isToday, true);
  assert.deepEqual(
    todayPart.upcoming.map((t) => t.rid),
    ["running-1", "next-1", "next-2"],
  );
  assert.deepEqual(
    todayPart.previous.map((t) => t.rid),
    ["past-2", "past-1"],
  );

  const pastPart = partitionTripsByNow(
    trips.map((t) => ({ ...t, serviceDate: "2026-12-01" })),
    "2026-12-01",
    now,
  );
  assert.equal(pastPart.isPastDate, true);
  assert.equal(pastPart.upcoming.length, 0);
  assert.equal(pastPart.previous[0].rid, "past-1");

  const futurePart = partitionTripsByNow(
    trips.map((t) => ({ ...t, serviceDate: "2026-12-03" })),
    "2026-12-03",
    now,
  );
  assert.equal(futurePart.isFutureDate, true);
  assert.equal(futurePart.previous.length, 0);
  assert.equal(futurePart.upcoming[0].rid, "past-1");
});

test("date and relative countdown formatters behave accurately", () => {
  assert.equal(formatUkDateShort("2026-12-02", "2026-12-02"), "Today");
  assert.equal(formatUkDateShort("2026-12-01", "2026-12-02"), "Yesterday");
  assert.equal(formatUkDateShort("2026-12-03", "2026-12-02"), "Tomorrow");
  assert.equal(formatUkDateShort("2026-11-28", "2026-12-02"), "Sat 28 Nov");

  const now = new Date("2026-12-02T12:00:00Z");
  assert.equal(formatMinutesUntil("2026-12-02T12:09:00Z", now), "in 9m");
  assert.equal(formatMinutesUntil("2026-12-02T13:12:00Z", now), "in 1h 12m");
  assert.equal(formatMinutesUntil("2026-12-02T11:58:00Z", now), "Due now");

  assert.equal(parseDateParam("2026-12-02"), "2026-12-02");
  assert.equal(parseDateParam("2026-02-30"), null);
  assert.equal(parseDateParam("not-a-date"), null);
});
