import { sql } from "drizzle-orm";
import { db } from "@/db";
import { stationCrowdingProfiles, stationLiveCrowding } from "@/db/schema";
import { getLiveTflMappings } from "@/lib/rail/tfl-naptan-map";

const TFL_BASE = "https://api.tfl.gov.uk";
const LIVE_POLL_INTERVAL_MS = 5 * 60_000;
const BASELINE_SYNC_INTERVAL_MS = 7 * 24 * 3600 * 1000;
const DAYS_OF_WEEK = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

interface TflLiveCrowdingResp {
  dataAvailable?: boolean;
  percentageOfBaseline?: number;
  timeUtc?: string | null;
  timeLocal?: string | null;
}

interface TflTimeBand {
  timeBand?: string;
  percentageOfBaseLine?: number;
  percentageOfBaseline?: number;
}

interface TflDayCrowdingResp {
  naptan?: string;
  dayOfWeek?: string;
  amPeakTimeBand?: string;
  pmPeakTimeBand?: string;
  timeBands?: TflTimeBand[];
}

function getSlot15mFromTimeLocal(timeLocal: string | null | undefined): {
  slot15m: number;
  dowGroup: string;
  periodKey: string;
} {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(now)) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  const periodKey = `${parts.year}-${parts.month}`;
  const weekday = (parts.weekday ?? "Mon").toLowerCase();
  const dowGroup =
    weekday === "sat" ? "sat" : weekday === "sun" ? "sun" : "weekday";

  let hh = Number(parts.hour === "24" ? "0" : parts.hour ?? "0");
  let mm = Number(parts.minute ?? "0");

  if (timeLocal) {
    const m = /\b(\d{2}):(\d{2})/.exec(timeLocal);
    if (m) {
      hh = Number(m[1]);
      mm = Number(m[2]);
    }
  }
  const slot15m = Math.max(0, Math.min(95, hh * 4 + Math.floor(mm / 15)));
  return { slot15m, dowGroup, periodKey };
}

function parseTimeBandSlot15m(band: string | undefined): number | null {
  if (!band) return null;
  const m = /^(\d{2}):(\d{2})/.exec(band.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh > 23 || mm > 59) {
    return null;
  }
  return hh * 4 + Math.floor(mm / 15);
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6000): Promise<T | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export class TflCrowdingPoller {
  private liveTimer: ReturnType<typeof setInterval> | null = null;
  private baselineTimer: ReturnType<typeof setInterval> | null = null;
  private runningLive = false;
  private runningBaseline = false;
  private readonly appKey: string | null;

  constructor() {
    this.appKey = process.env.TFL_APP_KEY?.trim() || null;
  }

  private withKey(path: string): string {
    if (!this.appKey) return `${TFL_BASE}${path}`;
    return `${TFL_BASE}${path}?app_key=${encodeURIComponent(this.appKey)}`;
  }

  start(): void {
    // Stagger initial runs slightly so startup doesn't spike DB/network
    setTimeout(() => void this.pollLive(), 15_000);
    setTimeout(() => void this.syncBaselines(), 45_000);

    this.liveTimer = setInterval(() => void this.pollLive(), LIVE_POLL_INTERVAL_MS);
    this.baselineTimer = setInterval(
      () => void this.syncBaselines(),
      BASELINE_SYNC_INTERVAL_MS,
    );
  }

  stop(): void {
    if (this.liveTimer) clearInterval(this.liveTimer);
    if (this.baselineTimer) clearInterval(this.baselineTimer);
    this.liveTimer = null;
    this.baselineTimer = null;
  }

  async pollLive(): Promise<number> {
    if (this.runningLive) return 0;
    this.runningLive = true;
    let updated = 0;

    try {
      const mappings = getLiveTflMappings();
      const seenNaptans = new Map<string, TflLiveCrowdingResp>();

      for (const m of mappings) {
        const naptan = m.tflLiveNaptan;
        if (!naptan) continue;

        let data = seenNaptans.get(naptan);
        if (data === undefined) {
          const fetched = await fetchJsonWithTimeout<TflLiveCrowdingResp>(
            this.withKey(`/crowding/${encodeURIComponent(naptan)}/Live`),
          );
          if (!fetched) continue;
          seenNaptans.set(naptan, fetched);
          data = fetched;
          // Gentle pacing well inside TfL rate limits
          await new Promise((r) => setTimeout(r, 120));
        }

        if (!data.dataAvailable || typeof data.percentageOfBaseline !== "number") {
          continue;
        }

        const pct = Math.max(
          0,
          Math.min(200, Math.round(data.percentageOfBaseline * 100)),
        );
        const { slot15m, dowGroup, periodKey } = getSlot15mFromTimeLocal(
          data.timeLocal,
        );

        for (const tiploc of m.tiplocs) {
          await db
            .insert(stationLiveCrowding)
            .values({
              tiploc,
              naptan,
              percentageOfBaseline: pct,
              timeLocal: data.timeLocal ?? null,
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: stationLiveCrowding.tiploc,
              set: {
                naptan: sql`excluded.naptan`,
                percentageOfBaseline: sql`excluded.percentage_of_baseline`,
                timeLocal: sql`excluded.time_local`,
                updatedAt: new Date(),
              },
            });

          await db
            .insert(stationCrowdingProfiles)
            .values({
              source: "tfl_live",
              periodKey,
              dowGroup,
              slot15m,
              tiploc,
              sampleCount: 1,
              avgCrowdingPct: pct,
              peakCrowdingPct: pct,
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [
                stationCrowdingProfiles.source,
                stationCrowdingProfiles.periodKey,
                stationCrowdingProfiles.dowGroup,
                stationCrowdingProfiles.slot15m,
                stationCrowdingProfiles.tiploc,
              ],
              set: {
                sampleCount: sql`${stationCrowdingProfiles.sampleCount} + 1`,
                avgCrowdingPct: sql`ROUND(((${stationCrowdingProfiles.avgCrowdingPct} * ${stationCrowdingProfiles.sampleCount}) + excluded.avg_crowding_pct)::numeric / (${stationCrowdingProfiles.sampleCount} + 1))::int`,
                peakCrowdingPct: sql`GREATEST(${stationCrowdingProfiles.peakCrowdingPct}, excluded.peak_crowding_pct)`,
                updatedAt: new Date(),
              },
            });
          updated += 1;
        }
      }
      if (updated > 0) {
        console.log(`[worker:tfl] Updated live station crowding for ${updated} TIPLOCs.`);
      }
    } catch (err) {
      console.warn("[worker:tfl] Live crowding poll error:", err);
    } finally {
      this.runningLive = false;
    }

    return updated;
  }

  async syncBaselines(): Promise<void> {
    if (this.runningBaseline) return;
    this.runningBaseline = true;

    try {
      const mappings = getLiveTflMappings();
      const fetchedByNaptan = new Map<string, TflDayCrowdingResp | null>();

      for (const m of mappings) {
        const naptan = m.tflLiveNaptan;
        if (!naptan) continue;

        let amPeak: string | null = null;
        let pmPeak: string | null = null;

        for (const day of DAYS_OF_WEEK) {
          const cacheKey = `${naptan}:${day}`;
          let resp = fetchedByNaptan.get(cacheKey);
          if (resp === undefined) {
            resp = await fetchJsonWithTimeout<TflDayCrowdingResp>(
              this.withKey(`/crowding/${encodeURIComponent(naptan)}/${day}`),
            );
            fetchedByNaptan.set(cacheKey, resp);
            await new Promise((r) => setTimeout(r, 120));
          }
          if (!resp || !Array.isArray(resp.timeBands)) continue;
          amPeak = amPeak ?? resp.amPeakTimeBand ?? null;
          pmPeak = pmPeak ?? resp.pmPeakTimeBand ?? null;

          const dowGroup = day.toLowerCase();
          const rows = [];
          for (const band of resp.timeBands) {
            const slot15m = parseTimeBandSlot15m(band.timeBand);
            const rawVal = band.percentageOfBaseLine ?? band.percentageOfBaseline;
            if (slot15m == null || typeof rawVal !== "number") continue;
            const pct = Math.max(0, Math.min(200, Math.round(rawVal * 100)));
            for (const tiploc of m.tiplocs) {
              rows.push({
                source: "tfl_baseline",
                periodKey: "baseline",
                dowGroup,
                slot15m,
                tiploc,
                sampleCount: 1,
                avgCrowdingPct: pct,
                peakCrowdingPct: pct,
                updatedAt: new Date(),
              });
            }
          }
          for (let i = 0; i < rows.length; i += 200) {
            await db
              .insert(stationCrowdingProfiles)
              .values(rows.slice(i, i + 200))
              .onConflictDoUpdate({
                target: [
                  stationCrowdingProfiles.source,
                  stationCrowdingProfiles.periodKey,
                  stationCrowdingProfiles.dowGroup,
                  stationCrowdingProfiles.slot15m,
                  stationCrowdingProfiles.tiploc,
                ],
                set: {
                  avgCrowdingPct: sql`excluded.avg_crowding_pct`,
                  peakCrowdingPct: sql`excluded.peak_crowding_pct`,
                  updatedAt: new Date(),
                },
              });
          }
        }

        if (amPeak || pmPeak) {
          for (const tiploc of m.tiplocs) {
            await db
              .update(stationLiveCrowding)
              .set({ amPeakBand: amPeak, pmPeakBand: pmPeak })
              .where(sql`${stationLiveCrowding.tiploc} = ${tiploc}`);
          }
        }
      }
      console.log("[worker:tfl] Synced TfL day-of-week station baselines.");
    } catch (err) {
      console.warn("[worker:tfl] Baseline sync error:", err);
    } finally {
      this.runningBaseline = false;
    }
  }
}
