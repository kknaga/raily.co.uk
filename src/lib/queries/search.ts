import { sql } from "drizzle-orm";
import { db } from "@/db";
import { getAllOperators } from "@/lib/rail/operators";
import { searchStations } from "@/lib/rail/stations";

export interface SearchResultItem {
  kind: "route" | "operator" | "train" | "station";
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
        subtitle: `TOC ${op.code} • Delay Repay ${op.delayRepayMin}+ min`,
        href: `/operator/${op.code}`,
      });
    }
    if (results.length >= 4) break;
  }

  // 2. Routes from DB
  try {
    const pattern = `%${q}%`;
    const routeRes = await db.execute(sql`
      SELECT slug, origin_name, dest_name, origin_crs, dest_crs
      FROM routes
      WHERE origin_name ILIKE ${pattern}
         OR dest_name ILIKE ${pattern}
         OR origin_crs ILIKE ${pattern}
         OR dest_crs ILIKE ${pattern}
         OR slug ILIKE ${pattern}
      ORDER BY id ASC
      LIMIT 6
    `);

    for (const row of routeRes.rows as Array<Record<string, unknown>>) {
      const originCrs = row.origin_crs ? ` (${row.origin_crs})` : "";
      const destCrs = row.dest_crs ? ` (${row.dest_crs})` : "";
      results.push({
        kind: "route",
        title: `${row.origin_name} → ${row.dest_name}`,
        subtitle: `Route profile${originCrs}${destCrs}`,
        href: `/route/${row.slug}`,
      });
    }

    // 3. Trains by headcode, UID, or RID
    const trainRes = await db.execute(sql`
      SELECT DISTINCT ON (uid)
        rid, uid, headcode, toc_code, service_date
      FROM service_runs
      WHERE headcode ILIKE ${pattern}
         OR uid ILIKE ${pattern}
         OR rid = ${q}
      ORDER BY uid, service_date DESC
      LIMIT 4
    `);

    for (const row of trainRes.rows as Array<Record<string, unknown>>) {
      results.push({
        kind: "train",
        title: row.headcode
          ? `Service ${row.headcode} (${row.uid})`
          : `Service ${row.uid}`,
        subtitle: `${row.toc_code} • Latest ${row.service_date}`,
        href: `/train/${encodeURIComponent(String(row.uid))}`,
      });
    }
  } catch {
    // DB unavailable during static/offline build; fall back gracefully
  }

  // 4. Static stations fallback (links to stations directory filter)
  const matchedStations = searchStations(q, 4);
  for (const st of matchedStations) {
    results.push({
      kind: "station",
      title: st.crs ? `${st.name} (${st.crs})` : st.name,
      subtitle: `TIPLOC ${st.tiploc} • Station directory`,
      href: `/stations?q=${encodeURIComponent(st.name)}`,
    });
  }

  return results.slice(0, 12);
}
