import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { effectiveStationCrsSql } from "@/lib/queries/leaderboards";
import { getTodayUkDateStr } from "@/lib/rail/operators";
import { getStationMatchRank, searchStations } from "@/lib/rail/stations";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 5 * 60_000;
let stationVolumeCache: {
  expiresAt: number;
  volumes: Map<string, number>;
} | null = null;

async function getStationVolumeMap(): Promise<Map<string, number>> {
  const now = Date.now();
  if (stationVolumeCache && stationVolumeCache.expiresAt > now) {
    return stationVolumeCache.volumes;
  }

  const volumes = new Map<string, number>();
  const crsExpr = effectiveStationCrsSql();
  const today = getTodayUkDateStr();
  try {
    const res = await db.execute(sql`
      WITH station_rows AS (
        SELECT ${crsExpr} AS effective_crs, total_calls
        FROM daily_station_stats
        WHERE stat_date <= ${today}
      )
      SELECT effective_crs AS crs, SUM(total_calls)::int AS calls
      FROM station_rows
      WHERE effective_crs IS NOT NULL
      GROUP BY effective_crs
    `);
    for (const row of res.rows as Array<{ crs: string; calls: number }>) {
      if (row.crs) {
        volumes.set(row.crs.toUpperCase(), Number(row.calls ?? 0));
      }
    }
  } catch {
    // Graceful fallback when DB is unavailable or unseeded
  }

  stationVolumeCache = {
    expiresAt: now + CACHE_TTL_MS,
    volumes,
  };
  return volumes;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  if (q.length < 2) {
    return NextResponse.json({ stations: [] });
  }

  const candidates = searchStations(q, 24, { passengerOnly: true });
  const volumes = await getStationVolumeMap();

  const sorted = [...candidates].sort((a, b) => {
    const rankA = getStationMatchRank(a, q, true) ?? 99;
    const rankB = getStationMatchRank(b, q, true) ?? 99;

    // Never demote an exact CRS match (rank 0) below non-exact matches
    if ((rankA === 0) !== (rankB === 0)) {
      return rankA === 0 ? -1 : 1;
    }

    if (rankA !== rankB) {
      return rankA - rankB;
    }

    const volA = a.crs ? (volumes.get(a.crs.toUpperCase()) ?? 0) : 0;
    const volB = b.crs ? (volumes.get(b.crs.toUpperCase()) ?? 0) : 0;
    if (volA !== volB) {
      return volB - volA;
    }

    return a.name.length - b.name.length || a.name.localeCompare(b.name);
  });

  const stations = sorted.slice(0, 8).map((s) => ({
    code: s.crs ?? s.tiploc,
    name: s.name,
    crs: s.crs,
    tiploc: s.tiploc,
  }));

  return NextResponse.json({ stations });
}
