import assert from "node:assert/strict";
import test from "node:test";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  aggregateRollupSlotMap,
  buildCorridorSlug,
  collectMatchedSlotScope,
  resolveCorridorFromSlug,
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
