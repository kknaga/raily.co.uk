---
date: 2026-12-23
site: raily
subject: architecture
status: current
superseded_by: null
bottom_line: "Two root causes silently dropped per-carriage crowding data on raily.co.uk: (1) aggregator.ts rollup buckets initialized coach arrays as null on first whole-train-only sample (Dec 1–17) and never lazily re-initialized when 9-coach arrays arrived (Dec 18+), dropping 38,584 rows; (2) computeBlendedHistoricalEstimate returned early on a single whole-train-only sample without falling through to corridor/neighbor scopes that had per-carriage breakdowns. Both fixed in bcbfae7, deployed, backfilled: coach_sum_pct rows went from 25,273 → 64,601 with 0 dropped."
tags: [raily, crowding, per-carriage, rollup, fallback, lazy-init, historical-estimate, coach-arrays]
commits: [bcbfae7, dafff33, 5832d3f]
conversation_id: 0f1a798d-1cef-46f0-9d90-7f5dacb59fce
portfolio_ref: null
---
# Raily Per-Carriage Crowding Rollup & Fallback Fix

**Bottom Line:** Two root causes silently dropped per-carriage crowding data on raily.co.uk: (1) aggregator.ts rollup buckets initialized coach arrays as null on first whole-train-only sample (Dec 1–17) and never lazily re-initialized when 9-coach arrays arrived (Dec 18+), dropping 38,584 rows; (2) computeBlendedHistoricalEstimate returned early on a single whole-train-only sample without falling through to corridor/neighbor scopes that had per-carriage breakdowns. Both fixed in bcbfae7, deployed, backfilled: coach_sum_pct rows went from 25,273 → 64,601 with 0 dropped.

# Raily Per-Carriage Crowding Rollup & Fallback Fix

## Problem
Per-carriage crowding bars were missing for Elizabeth line services (e.g., W20726 at Southall) due to two compounding bugs.

## Root Causes

### 1. Aggregator Lazy-Init Bug (`aggregator.ts`)
- `refreshCrowdingRollups` walked Dec 1→23 chronologically. Buckets first populated Dec 1–17 (when `coach_loadings` was NULL) initialized coach accumulators to `null`/`[]`.
- When Dec 18+ samples with full 9-coach arrays arrived for the same bucket, they were **silently dropped** — the bucket was already "initialized" as null.
- **Impact:** 38,584 rows in `crowding_stop_rollups` for 2026-12 had `coach_labels IS NOT NULL` but `coach_sum_pct IS NULL`.

### 2. Early Return in Historical Fallback (`historical-crowding.ts`)
- `computeBlendedHistoricalEstimate` returned immediately when `sample_count > 0`, even with `sample_count = 1` and empty coach arrays.
- Never fell through to Scope 2 (corridor route IDs, 236 samples with 9-coach breakdowns) or Scope 3 (neighbor slot, 28 samples).

## Fix (commit `bcbfae7`)

### Aggregator Changes
- Extracted `CrowdingRollupBucket` / `accumulateCrowdingRollupSample` and `UidCrowdingBucket` / `accumulateUidCrowdingSample`.
- Coach arrays now **lazily initialize** on first valid per-carriage reading, reconciling `coachCount` to `loads.length`.
- Empty per-coach slots fall back to `avgPct`/`p90Pct` instead of `0`.

### Historical Crowding Changes
- When Scopes 1–6 match a whole-train-only estimate, keeps it as `wholeFallback` and continues checking lower-priority scopes for a formation-compatible per-carriage donor.
- Projects donor carriage distribution via `projectCoachProfileOntoWholeTrain`.
- Direction safety: returns `wholeFallback.estimate` before Scope 7 so mixed-direction averages can't override.

### Tests
- 5 regression tests in `historical-crowding.test.ts`, 4 in new `aggregator.test.ts`.
- 192/192 tests passed, typecheck clean, lint clean.

## Backfill Results
| Metric | Before | After |
|--------|--------|-------|
| `crowding_stop_rollups` rows (2026-12) | 301,548 | 302,031 |
| Dropped (coach_sum_pct IS NULL) | 38,584 | 0 |
| With coach_sum_pct | 25,273 | 64,601 |

Backfill elapsed: 637,389ms (~10.6 min). Worker memory: 812.3MB (limit: 1800MB).

## Key Lesson
**Nullable accumulator fields in rollup aggregators must use lazy initialization** — initialize on first *valid* sample, not first sample ever. Early-return fallback chains must check data *quality*, not just existence.

## Timeless Invariants
- Rollup aggregators that accumulate nullable fields must lazily initialize on first valid sample, not on first sample ever — otherwise early null samples permanently poison the bucket.
- Multi-scope fallback chains must not return early on weak matches (sample_count=1, no per-carriage data); they should continue to stronger scopes and merge/borrow shape from wider scopes.
- Direction safety in fallback chains requires explicit ordering: direction-safe scopes must be checked before mixed/opposite-direction scopes, and the direction-safe result must be returned before the unsafe scope can override.

## Failed / Reverted / Do-Not-Repeat
- **Rollup buckets initialized coachSumPct/coachSampleCnt/coachHighCnt/coachLists to null/[] on first sample and never re-initialized when valid per-carriage arrays arrived later** — Dec 1–17 samples had coach_loadings=NULL (per-carriage saving only started Dec 17); Dec 18+ samples with full 9-coach arrays were silently dropped because the bucket was already 'initialized' as null *(Revisit: Any new nullable accumulator field in rollup buckets must use lazy initialization pattern)*
- **computeBlendedHistoricalEstimate returned early on sample_count=1 with no coach data, never reaching scopes with 236+ samples that had per-carriage breakdowns** — Early return condition was sample_count > 0 without checking whether coach arrays were populated *(Revisit: Fallback chains should check data quality (not just existence) before returning)*
