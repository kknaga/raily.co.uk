import type { MetadataRoute } from "next";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { routes } from "@/db/schema";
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
    "/journeys",
    "/trains",
    "/crowding",
    "/stations",
    "/about",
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
    const routeRows = await db
      .select({ slug: routes.slug })
      .from(routes)
      .orderBy(desc(routes.id))
      .limit(1000);
    for (const r of routeRows) {
      entries.push({
        url: absoluteUrl(`/route/${r.slug}`),
        changeFrequency: "hourly",
        priority: 0.7,
      });
    }
  } catch {
    // Allow sitemap build even if DB is offline
  }

  return entries;
}
