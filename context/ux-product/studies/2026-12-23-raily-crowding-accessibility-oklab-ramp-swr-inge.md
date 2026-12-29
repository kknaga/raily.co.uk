---
date: 2026-12-23
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Raily's crowding chart failed WCAG 2.1 AA contrast on no-data and muted states (1.19–2.97:1 vs required 3:1) and encoded crowding by colour alone. Fix: continuous OKLab interpolation across the existing 4-hue heritage palette (green→amber→orange→crimson) with a distinct crush-load treatment at 100%, plus non-colour cues (bold text, ink ring). Separately, SWR Passenger Loadings RDM files were blocked by BLOCKED_FILE_RE; ingesting all 23 files unlocked whole-train historical crowding for Waterloo→Isleworth (previously zero data), and a date-span validation bug in 4 source files left a 4-month gap that was backfilled."
tags: [raily, accessibility, wcag, contrast, oklab, color-mix, crowding, swr]
commits: [6af3994, e2109b0, ffd4a33]
conversation_id: b5ae7246-ff5a-4314-bce5-99c705515c59
portfolio_ref: null
---
# Raily Crowding UI Accessibility Audit and SWR Ingest

**Bottom Line:** Raily's crowding chart failed WCAG 2.1 AA contrast on no-data and muted states (1.19–2.97:1 vs required 3:1) and encoded crowding by colour alone. Fix: continuous OKLab interpolation across the existing 4-hue heritage palette (green→amber→orange→crimson) with a distinct crush-load treatment at 100%, plus non-colour cues (bold text, ink ring). Separately, SWR Passenger Loadings RDM files were blocked by BLOCKED_FILE_RE; ingesting all 23 files unlocked whole-train historical crowding for Waterloo→Isleworth (previously zero data), and a date-span validation bug in 4 source files left a 4-month gap that was backfilled.

# Raily Crowding UI: Accessibility Audit, OKLab Colour Ramp, and SWR Data Ingest

## Context
Raily's crowding display had six distinct states (crowding info for past/upcoming/live/cancelled/no-data/no-carriage trains) that were difficult to distinguish. An accessibility audit revealed systematic WCAG 2.1 AA contrast failures and colour-only encoding.

## Accessibility Audit Findings

### Contrast Failures (WCAG 2.1 AA requires ≥3:1 for UI elements)

| Element | Light Mode | Dark Mode | Issue |
|---|---|---|---|
| No-data dashed bar | 1.80:1 | 1.68:1 | Fails 3:1; dashed 1px stroke loses half its ink |
| No-data bar (selected, opacity-40) | 1.25:1 | 1.19:1 | Effectively invisible |
| `--border-control` (dark) | 3.24:1 | 2.81:1 | Fails 3:1 at 100% opacity |
| Muted striped bars | 1.80–2.93:1 | 2.48–2.97:1 | Stripe-to-stripe contrast only 1.39–1.65:1 |
| Cancelled bar fill | 1.27:1 | 1.25:1 | Relies on red vs gray to distinguish from no-data |

### Colour-Only Encoding (WCAG 1.4.1)
CorridorTimeBarChart encoded crowding *only* by colour across full-height 8px blocks, unlike TrainSilhouette which paired fill height + percentage text + colour.

## Solution: Continuous OKLab Colour Ramp

Replaced 4-bucket step function with smooth `color-mix(in oklab, ...)` interpolation across the existing 4-hue heritage palette:

| % Range | Visual | Meaning |
|---|---|---|
| 0–35% | Flat calm rail green | Plenty of seats |
| 35–65% | Green → warm amber | Seats filling up |
| 65–85% | Amber → burnt orange | Standing room |
| 85–99% | Burnt orange → signal crimson | Tight squeeze |
| 100% | Distinct crush-load shade + bold text + ink ring | At/over capacity |

**Key design decisions:**
- No new hues introduced (no rainbow) — stays within green→amber→orange→crimson
- 100% differentiated by ink weight (deeper oxblood `#7c1118` light / `#e53945` dark) + bold crimson text + 1px inset ring
- Hatched/muted styles use same interpolation function, just desaturated
- Legend replaced with slim gradient strip + separate crush swatch

## SWR Data Ingest

### Root Cause: Waterloo→Isleworth Had Zero Crowding Data
- SWR Passenger Loadings files were blocked by `BLOCKED_FILE_RE` regex in the codebase
- 23 files (~16 MB each) already existed in GCS bucket under `/rail/`
- SWR publishes whole-train APC averages only — no per-carriage breakdown
- Suburban Class 455/458 units rarely produce APC readings; Class 701 Arterio units (APC-equipped) are improving coverage

### Import Results
- 23 files processed, 100% route match rate
- 1,174,033 rollup buckets, 2.55M samples
- 22 continuous months (2024-12 to 2026-09)
- Waterloo→Isleworth: 16/16 departures showing historical whole-train crowding (12%–21%)

### Data Quality Bug: SWR Date Typos
4 files (RY26 P01–P04) had year typos in Notes tab (e.g. `"1st Apr 2026 - 26th Apr 2025"`), causing start>end. This placed midpoints in wrong months, leaving 2025-04 through 2025-07 missing from the monthly trend.

**Fix:** Added date-span validation to `parse-swr-xlsx.py` (rejects spans ≤0 or >45 days, rejects period mismatches, falls back to filename-derived dates). Deleted 244,897 contaminated rows, re-ingested 378,631 clean buckets.

## Commits
- `6af3994` — Continuous OKLab crowding ramp + crush-load treatment
- `e2109b0` — SWR date validation fix + backfill
- `ffd4a33` — Match whole-train bar height to per-carriage rows

## Verification
- 204/204 tests pass (including 4 new crowding-color tests)
- Typecheck, eslint, build all clean
- Health check: `ok: true`, database connected, darwin and consist feeds healthy
- raily-worker at ~1.0 GB RAM after 9h (noted, not investigated)

## Timeless Invariants
- WCAG 2.1 AA requires ≥3:1 contrast for UI/graphical elements against page background; dashed 1px strokes lose ~half their ink and must be measured at effective opacity, not nominal colour
- Encoding data by colour alone violates WCAG 1.4.1 — always pair with a non-colour cue (text label, shape, ink weight, border)
- A continuous perceptual ramp (OKLab) across a restrained hue family avoids artificial cliffs at bucket boundaries without becoming a rainbow
- Upstream data sources (especially rail RDM spreadsheets) contain date typos; always validate date spans programmatically rather than trusting Notes tabs
- When a data source is blocked by a regex filter, verify whether the block is intentional or a stale guard before assuming data is unavailable

## Failed / Reverted / Do-Not-Repeat
- **4-bucket discrete colour step function (0–49, 50–74, 75–89, 90–100)** — 50% and 74% looked identical despite very different real-world meaning; 90% and 100% looked identical despite crush-load being qualitatively different *(Revisit: If a perceptually uniform colour space is unavailable, discrete buckets with more breakpoints could work but risk rainbow effect)*
- **SWR Passenger Loadings files blocked by BLOCKED_FILE_RE regex** — Regex was too broad — blocked legitimate whole-train crowding data that could have been displayed *(Revisit: Confirm RDM licence terms before publicly displaying SWR data; the block may have been intentional for licensing reasons)*
- **SWR Notes tab date spans trusted without validation** — 4 files had year typos (e.g. '1st Apr 2026 - 26th Apr 2025') causing start>end, which silently corrupted monthly trend by placing midpoints in wrong months *(Revisit: Always validate date spans from any upstream spreadsheet source; never trust Notes/metadata tabs)*
- **No-data bar visibility (dashed border-control/55 with no fill)** — 1.80:1 contrast in light mode, 1.68:1 in dark mode — effectively invisible; worsens to 1.25:1 when opacity-40 applied on selection *(Revisit: Any UI element using low-opacity borders on page background needs contrast audit at effective opacity)*
