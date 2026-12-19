import { sql } from "drizzle-orm";
import { db } from "@/db";
import { cachedQuery } from "@/lib/cache";
import { formatTimeHm } from "@/lib/format";
import {
  ALL_UK_CITY_ID,
  getCityTiplocs,
  getSiteCityById,
  parseSiteCityId,
} from "@/lib/rail/cities";
import { resolveOperator } from "@/lib/rail/operators";
import { displayStationName } from "@/lib/rail/stations";
import { sqlExcludedTocs } from "./leaderboards";

export interface BusiestTrainCoach {
  coachNumber: string;
  loadingPct: number;
}

export interface BusiestTrainItem {
  rid: string;
  uid: string;
  tocCode: string;
  operatorShortName: string;
  originName: string;
  destName: string;
  depTimeHm: string;
  loadingPct: number;
  coaches: BusiestTrainCoach[];
  carriageCount: number | null;
  currentStationName: string | null;
}

export interface BusiestTrainsNowResult {
  cityId: string;
  cityLabel: string;
  capturedAtIso: string;
  trains: BusiestTrainItem[];
}

interface RawBusiestRow {
  rid: string;
  uid: string;
  toc_code: string;
  origin_tiploc: string;
  dest_tiploc: string;
  scheduled_departure: Date | string | null;
  actual_departure: Date | string | null;
  live_loading_pct: number | string;
  live_loading_coaches: unknown;
  live_loading_tiploc: string | null;
  carriage_count: number | string | null;
}

function clampPct(val: unknown): number {
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  const dt = val instanceof Date ? val : new Date(val);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

function parseCoaches(raw: unknown): BusiestTrainCoach[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];

  const out: BusiestTrainCoach[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as { coachNumber?: unknown; loadingPct?: unknown };
    if (obj.loadingPct == null) continue;
    const coachNumber = String(obj.coachNumber ?? out.length + 1).trim();
    if (!coachNumber) continue;
    out.push({
      coachNumber,
      loadingPct: clampPct(obj.loadingPct),
    });
  }
  return out;
}

export async function getBusiestTrainsNow(
  cityId?: string | null,
  limit = 6,
): Promise<BusiestTrainsNowResult> {
  const normalizedCityId = parseSiteCityId(cityId);
  const city = getSiteCityById(normalizedCityId);
  const safeLimit = Math.max(1, Math.min(12, Math.floor(limit)));
  const cacheKey = `busiest-now:${normalizedCityId}:${safeLimit}`;

  return cachedQuery(
    cacheKey,
    async () => {
      const capturedAtIso = new Date().toISOString();
      const tiplocs = city ? getCityTiplocs(city) : [];

      if (city && tiplocs.length === 0) {
        return {
          cityId: city.id,
          cityLabel: city.label,
          capturedAtIso,
          trains: [],
        };
      }

      const cityFilterSql =
        city && tiplocs.length > 0
          ? (() => {
              const tiplocArraySql = sql`ARRAY[${sql.join(
                tiplocs.map((t) => sql`${t}`),
                sql`, `,
              )}]::text[]`;
              return sql`AND (
                sr.origin_tiploc = ANY(${tiplocArraySql})
                OR sr.dest_tiploc = ANY(${tiplocArraySql})
                OR EXISTS (
                  SELECT 1
                  FROM service_stops ss
                  WHERE ss.rid = sr.rid
                    AND ss.is_cancelled = false
                    AND ss.tiploc = ANY(${tiplocArraySql})
                )
              )`;
            })()
          : sql``;

      const result = await db.execute(sql`
        SELECT
          sr.rid,
          sr.uid,
          sr.toc_code,
          sr.origin_tiploc,
          sr.dest_tiploc,
          sr.scheduled_departure,
          sr.actual_departure,
          sr.live_loading_pct,
          sr.live_loading_coaches,
          sr.live_loading_tiploc,
          sr.carriage_count
        FROM service_runs sr
        WHERE sr.live_loading_updated_at > NOW() - INTERVAL '30 minutes'
          AND sr.live_loading_pct IS NOT NULL
          AND sr.live_loading_pct >= 0
          AND sr.is_cancelled = false
          AND sr.status <> 'completed'
          AND sr.actual_arrival IS NULL
          AND sr.toc_code NOT IN (${sqlExcludedTocs()})
          ${cityFilterSql}
        ORDER BY
          sr.live_loading_pct DESC,
          (sr.live_loading_coaches IS NOT NULL) DESC,
          sr.live_loading_updated_at DESC
        LIMIT ${safeLimit}
      `);

      const rows = (result.rows ?? []) as unknown as RawBusiestRow[];

      const trains: BusiestTrainItem[] = rows.map((row) => {
        const op = resolveOperator(row.toc_code);
        const depIso = toIso(row.actual_departure ?? row.scheduled_departure);
        const carriageRaw =
          row.carriage_count != null ? Number(row.carriage_count) : null;
        const carriageCount =
          carriageRaw != null && Number.isFinite(carriageRaw) && carriageRaw > 0
            ? Math.round(carriageRaw)
            : null;

        return {
          rid: row.rid,
          uid: row.uid,
          tocCode: row.toc_code,
          operatorShortName: op.shortName,
          originName: displayStationName(row.origin_tiploc),
          destName: displayStationName(row.dest_tiploc),
          depTimeHm: formatTimeHm(depIso),
          loadingPct: clampPct(row.live_loading_pct),
          coaches: parseCoaches(row.live_loading_coaches),
          carriageCount,
          currentStationName: row.live_loading_tiploc
            ? displayStationName(row.live_loading_tiploc)
            : null,
        };
      });

      return {
        cityId: city ? city.id : ALL_UK_CITY_ID,
        cityLabel: city ? city.label : "All UK",
        capturedAtIso,
        trains,
      };
    },
    {
      ttlSec: 30,
      swrSec: 60,
      shouldCache: (value) => Boolean(value),
    },
  );
}
