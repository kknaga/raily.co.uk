import { sql } from "drizzle-orm";
import { db } from "@/db";
import { trainClassToSlug } from "@/lib/format";
import { getAllOperators } from "@/lib/rail/operators";
import { searchStations } from "@/lib/rail/stations";

export interface SearchResultItem {
  kind: "route" | "operator" | "train" | "station" | "fleet";
  title: string;
  subtitle: string;
  href: string;
}

export async function searchRailEntities(
  rawQuery: string,
): Promise<SearchResultItem[]> {
  const q = rawQuery.trim();
  if (q.length < 2) return [];

  const results: SearchResultItem[] = [];
  const qLower = q.toLowerCase();

  // 1. Operators (in-memory, instant)
  for (const op of getAllOperators()) {
    if (
      op.name.toLowerCase().includes(qLower) ||
      op.shortName.toLowerCase().includes(qLower) ||
      op.code.toLowerCase() === qLower
    ) {
      results.push({
        kind: "operator",
        title: op.name,
        subtitle: `Operator · Delay Repay ${op.delayRepayMin}+ min`,
        href: `/operator/${op.code}`,
      });
    }
    if (results.length >= 3) break;
  }

  // 2. Routes, trains, and rolling stock classes from DB
  try {
    const pattern = `%${q}%`;
    const [routeRes, trainRes, classRes] = await Promise.all([
      db.execute(sql`
        SELECT slug, origin_name, dest_name, origin_crs, dest_crs
        FROM routes
        WHERE origin_name ILIKE ${pattern}
           OR dest_name ILIKE ${pattern}
           OR origin_crs ILIKE ${pattern}
           OR dest_crs ILIKE ${pattern}
           OR slug ILIKE ${pattern}
        ORDER BY id ASC
        LIMIT 5
      `),
      db.execute(sql`
        SELECT DISTINCT ON (uid)
          rid, uid, headcode, toc_code, service_date
        FROM service_runs
        WHERE headcode ILIKE ${pattern}
           OR uid ILIKE ${pattern}
           OR rid = ${q}
        ORDER BY uid, service_date DESC
        LIMIT 3
      `),
      db.execute(sql`
        SELECT DISTINCT train_class
        FROM daily_fleet_stats
        WHERE train_class ILIKE ${pattern}
        ORDER BY train_class ASC
        LIMIT 3
      `),
    ]);

    for (const row of routeRes.rows as Array<Record<string, unknown>>) {
      const codePair =
        row.origin_crs && row.dest_crs
          ? `${row.origin_crs} to ${row.dest_crs}`
          : "Route profile";
      results.push({
        kind: "route",
        title: `${row.origin_name} to ${row.dest_name}`,
        subtitle: `Route · ${codePair}`,
        href: `/route/${row.slug}`,
      });
    }

    for (const row of classRes.rows as Array<{ train_class: string }>) {
      results.push({
        kind: "fleet",
        title: row.train_class,
        subtitle: "Rolling stock reliability & routes",
        href: `/train-class/${trainClassToSlug(row.train_class)}`,
      });
    }

    for (const row of trainRes.rows as Array<Record<string, unknown>>) {
      results.push({
        kind: "train",
        title: row.headcode
          ? `Service ${row.headcode}`
          : `Service ${row.uid}`,
        subtitle: `Train history · Latest ${row.service_date}`,
        href: `/train/${encodeURIComponent(String(row.uid))}`,
      });
    }
  } catch {
    // DB unavailable during static/offline build; fall back gracefully
  }

  // 3. Direct station profile links
  const matchedStations = searchStations(q, 4);
  for (const st of matchedStations) {
    const code = st.crs ?? st.tiploc;
    results.push({
      kind: "station",
      title: st.crs ? `${st.name} (${st.crs})` : st.name,
      subtitle: "Station timetable & reliability",
      href: `/station/${encodeURIComponent(code)}`,
    });
  }

  return results.slice(0, 12);
}
