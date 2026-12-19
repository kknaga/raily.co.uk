import type { MetadataRoute } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { cachedQuery } from "@/lib/cache";
import { trainClassToSlug } from "@/lib/format";
import {
  effectiveStationCrsSql,
  getCutoffDateStr,
  sqlExcludedTocs,
} from "@/lib/queries/leaderboards";
import { buildCorridorSlug } from "@/lib/saved-rail";
import { displayStationName } from "@/lib/rail/stations";
import { getAllOperators, getTodayUkDateStr } from "@/lib/rail/operators";
import { RAIL_GUIDES } from "@/lib/rail/guides";
import { absoluteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const today = getTodayUkDateStr();
  return cachedQuery(
    `sitemap:${today}`,
    () => buildSitemap(today),
    { ttlSec: 600, swrSec: 1200 },
  );
}

async function buildSitemap(today: string): Promise<MetadataRoute.Sitemap> {
  const staticPaths: Array<{ path: string; priority: number }> = [
    { path: "/", priority: 1 },
    { path: "/crowding", priority: 0.9 },
    { path: "/stats", priority: 0.85 },
    { path: "/stations", priority: 0.8 },
    { path: "/journey", priority: 0.8 },
    { path: "/delay-repay", priority: 0.8 },
    { path: "/reliability", priority: 0.8 },
    { path: "/trains", priority: 0.8 },
    { path: "/guides", priority: 0.8 },
    { path: "/random-ride", priority: 0.8 },
    { path: "/about", priority: 0.6 },
    { path: "/contact", priority: 0.6 },
    { path: "/privacy", priority: 0.5 },
    { path: "/terms", priority: 0.5 },
  ];

  const entries: MetadataRoute.Sitemap = staticPaths.map((p) => ({
    url: absoluteUrl(p.path),
    changeFrequency: "hourly",
    priority: p.priority,
  }));

  for (const guide of RAIL_GUIDES) {
    entries.push({
      url: absoluteUrl(`/guides/${guide.slug}`),
      changeFrequency: "weekly",
      priority: 0.8,
    });
  }

  for (const op of getAllOperators()) {
    entries.push({
      url: absoluteUrl(`/operator/${op.code}`),
      changeFrequency: "hourly",
      priority: 0.7,
    });
  }

  const crsExpr = effectiveStationCrsSql();
  const cutoff30d = getCutoffDateStr("30d");
  const excludedTocs = sqlExcludedTocs();

  try {
    const [routeRowsRes, stationRows, fleetRows] = await Promise.all([
      db.execute(sql`
        SELECT
          r.slug,
          r.origin_tiploc,
          r.dest_tiploc,
          r.origin_name,
          r.dest_name,
          r.is_circular
        FROM daily_route_stats d
        INNER JOIN routes r ON r.id = d.route_id
        WHERE d.stat_date >= ${cutoff30d}
          AND d.stat_date <= ${today}
          AND d.toc_code NOT IN (${excludedTocs})
          AND (r.origin_tiploc <> r.dest_tiploc OR r.is_circular)
        GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.is_circular
        HAVING SUM(d.total_runs) >= 50
        ORDER BY SUM(d.total_runs) DESC
        LIMIT 400
      `),
      db.execute(sql`
        WITH station_rows AS (
          SELECT tiploc, ${crsExpr} AS effective_crs, total_calls
          FROM daily_station_stats
          WHERE stat_date <= ${today}
        )
        SELECT
          effective_crs AS crs,
          (ARRAY_AGG(tiploc ORDER BY total_calls DESC))[1] AS tiploc
        FROM station_rows
        WHERE effective_crs IS NOT NULL
          AND LEFT(effective_crs, 1) <> 'X'
        GROUP BY effective_crs
        ORDER BY SUM(total_calls) DESC
        LIMIT 200
      `),
      db.execute(sql`
        SELECT DISTINCT train_class
        FROM daily_fleet_stats
        LIMIT 100
      `),
    ]);

    const seenCorridors = new Set<string>();
    for (const r of routeRowsRes.rows as Array<{
      slug: string;
      origin_tiploc: string;
      dest_tiploc: string;
      origin_name: string;
      dest_name: string;
      is_circular: boolean;
    }>) {
      if (!r.is_circular && seenCorridors.size < 300) {
        const fromName = displayStationName(r.origin_tiploc, r.origin_name);
        const toName = displayStationName(r.dest_tiploc, r.dest_name);
        if (fromName !== toName) {
          const cSlug = buildCorridorSlug(fromName, toName);
          if (!seenCorridors.has(cSlug)) {
            seenCorridors.add(cSlug);
            entries.push({
              url: absoluteUrl(`/crowding/${cSlug}`),
              changeFrequency: "hourly",
              priority: 0.8,
            });
            entries.push({
              url: absoluteUrl(`/crowding/${cSlug}/history`),
              changeFrequency: "daily",
              priority: 0.7,
            });
          }
        }
      }
      entries.push({
        url: absoluteUrl(`/route/${r.slug}`),
        changeFrequency: "hourly",
        priority: 0.7,
      });
    }

    for (const s of stationRows.rows as Array<{ tiploc: string; crs: string | null }>) {
      entries.push({
        url: absoluteUrl(`/station/${encodeURIComponent(s.crs ?? s.tiploc)}`),
        changeFrequency: "daily",
        priority: 0.6,
      });
    }

    for (const f of fleetRows.rows as Array<{ train_class: string }>) {
      entries.push({
        url: absoluteUrl(`/train-class/${trainClassToSlug(f.train_class)}`),
        changeFrequency: "daily",
        priority: 0.6,
      });
    }
  } catch {
    // Allow sitemap build even if DB is offline
  }

  return entries;
}
