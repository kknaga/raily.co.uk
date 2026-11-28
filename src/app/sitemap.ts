import type { MetadataRoute } from "next";
import { desc, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { routes } from "@/db/schema";
import { trainClassToSlug } from "@/lib/format";
import { getAllOperators } from "@/lib/rail/operators";
import { absoluteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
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

  try {
    const [routeRows, stationRows, fleetRows] = await Promise.all([
      db
        .select({ slug: routes.slug })
        .from(routes)
        .where(or(ne(routes.originTiploc, routes.destTiploc), routes.isCircular))
        .orderBy(desc(routes.id))
        .limit(1000),
      db.execute(sql`
        SELECT tiploc, MAX(crs) AS crs
        FROM daily_station_stats
        WHERE crs IS NOT NULL
        GROUP BY tiploc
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
