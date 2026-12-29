---
date: 2026-12-23
site: raily
subject: metrics
status: current
superseded_by: null
bottom_line: "Raily's GCS bucket (dns-hole-data-landing, project dns-hole, us-central1) is comfortably within Google Cloud Always Free tier on all four dimensions as of Dec 23 2026: storage ~1.8 GiB-mo projected vs 5 GiB-mo limit (36%), Class A ops ~1,130 vs 5,000 (23%), Class B ops ~750 vs 50,000 (1.5%), egress ~13.5 GiB vs 100 GiB (14%). The only risk vector is sustained storage if Rail Data Marketplace keeps pushing multi-GiB crowding CSV batches faster than the 8-day lifecycle rule purges them."
tags: [gcp, gcs, free-tier, raily, storage, egress, lifecycle, rail-data-marketplace]
commits: []
conversation_id: 8168e3b8-07a6-4661-a446-e0865e2276ee
portfolio_ref: null
---
# Raily GCP GCS Free-Tier Usage Audit & Lifecycle Tuning

**Bottom Line:** Raily's GCS bucket (dns-hole-data-landing, project dns-hole, us-central1) is comfortably within Google Cloud Always Free tier on all four dimensions as of Dec 23 2026: storage ~1.8 GiB-mo projected vs 5 GiB-mo limit (36%), Class A ops ~1,130 vs 5,000 (23%), Class B ops ~750 vs 50,000 (1.5%), egress ~13.5 GiB vs 100 GiB (14%). The only risk vector is sustained storage if Rail Data Marketplace keeps pushing multi-GiB crowding CSV batches faster than the 8-day lifecycle rule purges them.

# Raily GCP GCS Free-Tier Usage Audit

**Date:** 2026-12-23 | **Bucket:** `dns-hole-data-landing` (project `dns-hole`, region `us-central1`)

## Free-Tier Eligibility
All bucket settings qualify for Google Cloud Always Free:
- Region: `us-central1` (eligible)
- Storage class: `STANDARD` (eligible)
- Versioning: disabled | Soft Delete: disabled
- Lifecycle rule: auto-delete at age = 8 days

## December 2026 Usage vs. Always Free Limits

| Metric | Free Limit (monthly) | Used Dec 1–23 | Projected Full Month | % of Limit |
|---|---|---|---|---|
| Regional Storage | 5 GiB-mo | 0.67 GiB-mo | ~1.81 GiB-mo | 36% |
| Class A Ops | 5,000 | 934 | ~1,130 | 23% |
| Class B Ops | 50,000 | 719 | ~750 | 1.5% |
| Egress (NA→internet) | 100 GiB | 12.10 GiB | ~13.5 GiB | 14% |

**Verdict:** All dimensions safely within free tier.

## Steady-State vs. Burst
- **Steady-state** (hourly `raily-worker` poll): ~744 Class A ops/mo, ~60 Class B ops/mo, ~5 GiB egress/mo.
- **Dec 18–20 burst**: ~11.9 GiB egress + ~538 ListObjects from one-off RDM crowding imports (Loading_Data, Average Passenger Counts, Class 345 FLU loadweight).

## Risk & Mitigation
- **Risk:** Sustained storage approaching 5 GiB-mo if RDM pushes multi-GiB batches faster than the 8-day lifecycle purges them.
- **Mitigation:** Shorten lifecycle rule from 8 days to 2–3 days (worker polls hourly, so data older than 3 days is redundant).

## Caveats
- Cloud Billing API disabled on `dns-hole`; figures from Cloud Monitoring + live object listing, not billing invoices.
- Always Free limits are shared across all projects on the same billing account in eligible regions.

## Timeless Invariants
- GCP Always Free tier for Cloud Storage applies only to us-central1, us-east1, and us-west1 regions with STANDARD storage class.
- Always Free limits are shared across all projects on the same billing account in eligible regions.
- DeleteObject operations are free (not counted against Class A/B op limits).
- Soft Delete disabled (retentionDurationSeconds=0) prevents deleted files from accruing 7 extra days of billable storage.
- Object versioning disabled prevents noncurrent versions from inflating storage usage.

## Failed / Reverted / Do-Not-Repeat
- **N/A — no failed approach, but a latent risk was identified.** — If Rail Data Marketplace continuously pushes ~3.5–4+ GiB of crowding files within every 8-day window, sustained storage could approach the 5 GiB-month free tier ceiling. *(Revisit: Monitor monthly storage GiB-mo metric; if it consistently exceeds 4 GiB-mo, shorten the lifecycle rule from 8 days to 2–3 days (raily-worker polls hourly so data older than 3 days is redundant).)*
