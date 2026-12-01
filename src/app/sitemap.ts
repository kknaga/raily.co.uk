import type { MetadataRoute } from "next";
import { desc, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { routes } from "@/db/schema";
import { cachedQuery } from "@/lib/cache";
import { trainClassToSlug } from "@/lib/format";
import { effectiveStationCrsSql } from "@/lib/queries/leaderboards";
import { getTodayUkDateStr } from "@/lib/rail/operators";
import { getAllOperators } from "@/lib/rail/operators";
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
  const staticPaths = [
    "/",
    "/delays",
    "/cancellations",
    "/punctuality",
    "/delay-repay",
    "/operators",
    "/journey",
    "/journeys",
    "/trains",
    "/crowding",
    "/stations",
    "/random-ride",
    "/about",
    "/privacy",
  ];

  const entries: MetadataRoute.Sitemap = staticPaths.map((p) => ({
    url: absoluteUrl(p),
    changeFrequency: "hourly",
    priority: p === "/" ? 1 : 0.8,
  }));

  for (const op of getAllOperators()) {
    entries.push({
      url: absoluteUrl(`/operator/${op.code}`),
      changeFrequency: "hourly",
      priority: 0.7,
    });
  }

  const crsExpr = effectiveStationCrsSql();

  try {
    const [routeRows, stationRows, fleetRows] = await Promise.all([
      db
        .select({ slug: routes.slug })
        .from(routes)
        .where(or(ne(routes.originTiploc, routes.destTiploc), routes.isCircular))
        .orderBy(desc(routes.id))
        .limit(1000),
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
        LIMIT 300
      `),
      db.execute(sql`
        SELECT DISTINCT train_class
        FROM daily_fleet_stats
        LIMIT 100
      `),
    ]);

    for (const r of routeRows) {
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
