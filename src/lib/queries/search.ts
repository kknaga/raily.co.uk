import { sql } from "drizzle-orm";
import { db } from "@/db";
import { cachedQuery } from "@/lib/cache";
import { trainClassToSlug } from "@/lib/format";
import {
  EXCLUDED_TOC_CODES,
  getCanonicalOperators,
  getTodayUkDateStr,
} from "@/lib/rail/operators";
import {
  displayStationName,
  resolveStation,
  searchStations,
} from "@/lib/rail/stations";

export interface SearchResultItem {
  kind: "route" | "operator" | "train" | "station" | "fleet";
  title: string;
  subtitle: string;
  href: string;
  tocCode?: string;
}

export async function searchRailEntities(
  rawQuery: string,
): Promise<SearchResultItem[]> {
  const q = rawQuery.trim();
  if (q.length < 2) return [];
  const qLower = q.toLowerCase();
  const today = getTodayUkDateStr();
  return cachedQuery(
    `search:${qLower}:${today}`,
    () => loadSearchRailEntities(q, qLower, today),
    { ttlSec: 60, swrSec: 180 },
  );
}

async function loadSearchRailEntities(
  q: string,
  qLower: string,
  today: string,
): Promise<SearchResultItem[]> {
  const results: SearchResultItem[] = [];

  // 1. Operators (in-memory, instant)
  for (const op of getCanonicalOperators()) {
    if (
      op.name.toLowerCase().includes(qLower) ||
      op.shortName.toLowerCase().includes(qLower) ||
      op.code.toLowerCase() === qLower
    ) {
      results.push({
        kind: "operator",
        title: op.name,
        subtitle: `Operator · ${op.compensationScheme} ${op.delayRepayMin}+ min`,
        href: `/operator/${op.code}`,
        tocCode: op.code,
      });
    }
    if (results.length >= 3) break;
  }

  // 2. Routes, trains, and rolling stock classes from DB
  const excludedTocs = sql.join(
    EXCLUDED_TOC_CODES.map((c) => sql`${c}`),
    sql`, `,
  );
  try {
    const pattern = `%${q}%`;
    const [routeRes, trainRes, classRes] = await Promise.all([
      db.execute(sql`
        SELECT slug, origin_tiploc, dest_tiploc, origin_name, dest_name, origin_crs, dest_crs
        FROM routes
        WHERE (origin_tiploc <> dest_tiploc OR is_circular)
          AND (
            origin_name ILIKE ${pattern}
            OR dest_name ILIKE ${pattern}
            OR origin_crs ILIKE ${pattern}
            OR dest_crs ILIKE ${pattern}
            OR origin_tiploc ILIKE ${pattern}
            OR dest_tiploc ILIKE ${pattern}
            OR slug ILIKE ${pattern}
          )
        ORDER BY id ASC
        LIMIT 5
      `),
      db.execute(sql`
        SELECT DISTINCT ON (uid)
          rid, uid, headcode, toc_code, service_date
        FROM service_runs
        WHERE toc_code NOT IN (${excludedTocs})
          AND service_date <= ${today}
          AND (
            headcode ILIKE ${pattern}
            OR uid ILIKE ${pattern}
            OR rid = ${q}
          )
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
      const originTiploc = String(row.origin_tiploc ?? "");
      const destTiploc = String(row.dest_tiploc ?? "");
      const originName = originTiploc
        ? displayStationName(originTiploc, row.origin_name)
        : String(row.origin_name);
      const destName = destTiploc
        ? displayStationName(destTiploc, row.dest_name)
        : String(row.dest_name);
      const originCrs =
        (originTiploc ? resolveStation(originTiploc).crs : null) ??
        (row.origin_crs ? String(row.origin_crs) : null);
      const destCrs =
        (destTiploc ? resolveStation(destTiploc).crs : null) ??
        (row.dest_crs ? String(row.dest_crs) : null);
      const codePair =
        originCrs && destCrs ? `${originCrs} to ${destCrs}` : "Route profile";
      results.push({
        kind: "route",
        title: `${originName} to ${destName}`,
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
        tocCode: row.toc_code ? String(row.toc_code) : undefined,
      });
    }
  } catch {
    // DB unavailable during static/offline build; fall back gracefully
  }

  // 3. Direct passenger station profile links
  const matchedStations = searchStations(q, 4, { passengerOnly: true });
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
