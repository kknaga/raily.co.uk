import assert from "node:assert/strict";
import test from "node:test";
import { resolveDisplayRunStatus } from "./profiles";

test("resolveDisplayRunStatus keeps future or freshly departed scheduled runs as scheduled and marks past unconfirmed runs", () => {
  const today = "2026-12-14";
  const nowMs = Date.parse("2026-12-14T11:30:00.000Z");

  // Future date stays scheduled
  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "scheduled",
        isCancelled: false,
        isPartCancelled: false,
        actualArrival: null,
        scheduledArrival: "2026-12-15T09:00:00.000Z",
        scheduledDeparture: "2026-12-15T08:00:00.000Z",
        serviceDate: "2026-12-15",
      },
      today,
      nowMs,
    ),
    "scheduled",
  );

  // Later today stays scheduled
  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "scheduled",
        isCancelled: false,
        isPartCancelled: false,
        actualArrival: null,
        scheduledArrival: "2026-12-14T13:00:00.000Z",
        scheduledDeparture: "2026-12-14T12:00:00.000Z",
        serviceDate: today,
      },
      today,
      nowMs,
    ),
    "scheduled",
  );

  // Slightly past departure (-5m) with future arrival stays scheduled
  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "scheduled",
        isCancelled: false,
        isPartCancelled: false,
        actualArrival: null,
        scheduledArrival: "2026-12-14T12:15:00.000Z",
        scheduledDeparture: "2026-12-14T11:25:00.000Z",
        serviceDate: today,
      },
      today,
      nowMs,
    ),
    "scheduled",
  );

  // Past scheduled arrival (-1m) becomes unconfirmed
  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "scheduled",
        isCancelled: false,
        isPartCancelled: false,
        actualArrival: null,
        scheduledArrival: "2026-12-14T11:29:00.000Z",
        scheduledDeparture: "2026-12-14T10:15:00.000Z",
        serviceDate: today,
      },
      today,
      nowMs,
    ),
    "unconfirmed",
  );

  // Past departure (-20m) with future arrival becomes unconfirmed
  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "scheduled",
        isCancelled: false,
        isPartCancelled: false,
        actualArrival: null,
        scheduledArrival: "2026-12-14T12:30:00.000Z",
        scheduledDeparture: "2026-12-14T11:10:00.000Z",
        serviceDate: today,
      },
      today,
      nowMs,
    ),
    "unconfirmed",
  );

  // Missing timestamps on earlier date becomes unconfirmed
  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "scheduled",
        isCancelled: false,
        isPartCancelled: false,
        actualArrival: null,
        scheduledArrival: null,
        scheduledDeparture: null,
        serviceDate: "2026-12-13",
      },
      today,
      nowMs,
    ),
    "unconfirmed",
  );
});

test("resolveDisplayRunStatus handles running, completed, cancelled, and part-cancelled states", () => {
  const today = "2026-12-14";
  const nowMs = Date.parse("2026-12-14T11:30:00.000Z");

  // Running within 6h of scheduledArrival stays running
  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "running",
        isCancelled: false,
        isPartCancelled: false,
        actualArrival: null,
        scheduledArrival: "2026-12-14T10:00:00.000Z",
        scheduledDeparture: "2026-12-14T08:30:00.000Z",
        serviceDate: today,
      },
      today,
      nowMs,
    ),
    "running",
  );

  // Running >6h after scheduledArrival becomes unconfirmed
  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "running",
        isCancelled: false,
        isPartCancelled: false,
        actualArrival: null,
        scheduledArrival: "2026-12-14T05:00:00.000Z",
        scheduledDeparture: "2026-12-14T03:30:00.000Z",
        serviceDate: today,
      },
      today,
      nowMs,
    ),
    "unconfirmed",
  );

  // Completed with actualArrival stays completed
  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "completed",
        isCancelled: false,
        isPartCancelled: false,
        actualArrival: "2026-12-14T09:14:00.000Z",
        scheduledArrival: "2026-12-14T09:12:00.000Z",
        scheduledDeparture: "2026-12-14T07:50:00.000Z",
        serviceDate: today,
      },
      today,
      nowMs,
    ),
    "completed",
  );

  // Cancelled & part-cancelled remain unchanged
  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "cancelled",
        isCancelled: true,
        isPartCancelled: false,
        actualArrival: null,
        scheduledArrival: "2026-12-14T09:12:00.000Z",
        scheduledDeparture: "2026-12-14T07:50:00.000Z",
        serviceDate: today,
      },
      today,
      nowMs,
    ),
    "cancelled",
  );

  assert.equal(
    resolveDisplayRunStatus(
      {
        status: "scheduled",
        isCancelled: false,
        isPartCancelled: true,
        actualArrival: null,
        scheduledArrival: "2026-12-14T09:12:00.000Z",
        scheduledDeparture: "2026-12-14T07:50:00.000Z",
        serviceDate: today,
      },
      today,
      nowMs,
    ),
    "scheduled",
  );
});
