import "dotenv/config";
import readline from "node:readline";
import { Storage } from "@google-cloud/storage";
import { sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { crowdingStopRollups } from "@/db/schema";

const CLASS_345_CAR_CAPACITY = 167; // 1,500 full train capacity / 9 carriages
const COACH_LABELS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
const PASSENGER_HEADCODE_RE = /^[129][A-Z0-9]{3}$/i;

const LOCATION_TO_TIPLOC: Record<string, string> = {
  "abbey wood": "ABWDXR",
  "acton mainline": "ACTONML",
  "acton main line": "ACTONML",
  burnham: "BNHAM",
  "bond street": "BONDST",
  brentwood: "BRTWOOD",
  "canary wharf": "CANWHRF",
  "chadwell heath": "CHDWLHT",
  "custom house": "CUSTMHS",
  "ealing broadway": "EALINGB",
  farringdon: "FRNDXR",
  "forest gate": "FRSTGT",
  "gidea park": "GIDEAPK",
  goodmayes: "GODMAYS",
  hanwell: "HANWELL",
  "hayes & harlington": "HAYESAH",
  "harold wood": "HRLDWOD",
  "heathrow t1, 2 & 3": "HTRWAPT",
  "heathrow t123": "HTRWAPT",
  "heathrow t4": "HTRWTM4",
  "heathrow t5": "HTRWTM5",
  ilford: "ILFORD",
  iver: "IVER",
  langley: "LANGLEY",
  "liverpool street": "LIVSTLL",
  "manor park": "MANRPK",
  maidenhead: "MDNHEAD",
  maryland: "MRYLAND",
  paddington: "PADTLL",
  reading: "RDNGSTN",
  romford: "ROMFORD",
  shenfield: "SHENFLD",
  slough: "SLOUGH",
  stratford: "STFD",
  southall: "STHALL",
  "seven kings": "SVNKNGS",
  taplow: "TAPLOW",
  "tottenham court road": "TOTCTRD",
  twyford: "TWYFORD",
  whitechapel: "WCHAPXR",
  "west drayton": "WDRYTON",
  "west ealing": "WEALING",
  woolwich: "WOLWXR",
};

const READING_BRANCH_TIPLOCS = new Set([
  "RDNGSTN",
  "TWYFORD",
  "MDNHEAD",
  "TAPLOW",
  "BNHAM",
  "SLOUGH",
  "LANGLEY",
  "IVER",
  "WDRYTON",
]);

const WEST_OF_PAD_TIPLOCS = new Set([
  ...READING_BRANCH_TIPLOCS,
  "STHALL",
  "HAYESAH",
  "EALINGB",
  "ACTONML",
  "HANWELL",
  "WEALING",
  "HTRWAPT",
  "HTRWTM4",
  "HTRWTM5",
]);

const ABWD_BRANCH_TIPLOCS = new Set([
  "ABWDXR",
  "WOLWXR",
  "CUSTMHS",
  "CANWHRF",
]);

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function mapLocationToTiploc(rawLoc: string): string | null {
  if (!rawLoc || rawLoc === "NULL") return null;
  const cleaned = rawLoc.replace(/\([^)]*\)\s*$/, "").trim().toLowerCase();
  return LOCATION_TO_TIPLOC[cleaned] ?? null;
}

function parseReadingTimestamp(raw: string): {
  dateStr: string;
  yearMonth: string;
  dow: number;
  slot30m: number;
  tsSort: number;
} | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/.exec(
    raw.trim(),
  );
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = Number(m[4]);
  const mm = Number(m[5]);
  const ss = Number(m[6]);
  if (hh > 23 || mm > 59 || ss > 59) return null;

  const utcDay = new Date(Date.UTC(y, mo - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  const dow = utcDay === 0 ? 6 : utcDay - 1; // 0=Mon..6=Sun
  return {
    dateStr: `${m[1]}-${m[2]}-${m[3]}`,
    yearMonth: `${m[1]}-${m[2]}`,
    dow,
    slot30m: hh * 2 + (mm >= 30 ? 1 : 0),
    tsSort: hh * 3600 + mm * 60 + ss,
  };
}

function resolveFallbackRouteId(
  headcode: string,
  tiploc: string,
  routeByPair: Map<string, number>,
): number | null {
  const prefix = headcode.slice(0, 2).toUpperCase();
  let pair: string | null = null;
  switch (prefix) {
    case "9U":
      pair = READING_BRANCH_TIPLOCS.has(tiploc)
        ? "RDNGSTN|ABWDXR"
        : "HTRWTM4|ABWDXR";
      break;
    case "9W":
      pair = WEST_OF_PAD_TIPLOCS.has(tiploc)
        ? "HTRWTM5|SHENFLD"
        : "PADTLL|SHENFLD";
      break;
    case "9C":
      pair = "PADTLL|GIDEAPK";
      break;
    case "9H":
      pair = "ABWDXR|HTRWTM4";
      break;
    case "9R":
      pair = "ABWDXR|RDNGSTN";
      break;
    case "9T":
      pair = "SHENFLD|HTRWTM5";
      break;
    case "9N":
      pair = "ABWDXR|MDNHEAD";
      break;
    case "9Y":
      pair = ABWD_BRANCH_TIPLOCS.has(tiploc)
        ? "ABWDXR|PADTLL"
        : "SHENFLD|PADTLL";
      break;
    case "2W":
      pair = "LIVST|SHENFLD";
      break;
    case "2C":
      pair = "LIVST|GIDEAPK";
      break;
    case "2Y":
      pair = "RDNGSTN|PADTON";
      break;
  }
  return pair ? (routeByPair.get(pair) ?? null) : null;
}

interface RollupAccum {
  yearMonth: string;
  dow: number;
  slot30m: number;
  routeId: number;
  tiploc: string;
  sampleCount: number;
  sumPct: number;
  highCount: number;
  veryHighCount: number;
  coachSumPct: number[];
  coachSampleCnt: number[];
  coachHighCnt: number[];
}

async function flushRollupBuckets(buckets: RollupAccum[]): Promise<void> {
  if (buckets.length === 0) return;
  const rowsToUpsert = buckets.map((b) => ({
    yearMonth: b.yearMonth,
    dow: b.dow,
    slot30m: b.slot30m,
    routeId: b.routeId,
    tiploc: b.tiploc,
    tocCode: "XR",
    coachCount: 9,
    sampleCount: b.sampleCount,
    sumPct: b.sumPct,
    highCount: b.highCount,
    veryHighCount: b.veryHighCount,
    shortFormCount: 0,
    coachLabels: COACH_LABELS,
    coachSumPct: b.coachSumPct,
    coachSampleCnt: b.coachSampleCnt,
    coachHighCnt: b.coachHighCnt,
    updatedAt: new Date(),
  }));

  for (let i = 0; i < rowsToUpsert.length; i += 250) {
    const chunk = rowsToUpsert.slice(i, i + 250);
    await db
      .insert(crowdingStopRollups)
      .values(chunk)
      .onConflictDoUpdate({
        target: [
          crowdingStopRollups.yearMonth,
          crowdingStopRollups.dow,
          crowdingStopRollups.slot30m,
          crowdingStopRollups.routeId,
          crowdingStopRollups.tiploc,
          crowdingStopRollups.tocCode,
          crowdingStopRollups.coachCount,
        ],
        set: {
          sampleCount: sql`excluded.sample_count`,
          sumPct: sql`excluded.sum_pct`,
          highCount: sql`excluded.high_count`,
          veryHighCount: sql`excluded.very_high_count`,
          coachLabels: sql`excluded.coach_labels`,
          coachSumPct: sql`excluded.coach_sum_pct`,
          coachSampleCnt: sql`excluded.coach_sample_cnt`,
          coachHighCnt: sql`excluded.coach_high_cnt`,
          updatedAt: new Date(),
        },
      });
  }
}

async function main() {
  const bucketName = process.env.GCS_TIMETABLE_BUCKET?.trim();
  if (!bucketName) {
    throw new Error("GCS_TIMETABLE_BUCKET is required");
  }

  const limitArg = process.argv.find((a) => a.startsWith("--limit="));
  const fileLimit = limitArg ? Number.parseInt(limitArg.slice(8), 10) : 0;

  // 1. Load headcode -> route_id & (origin, dest) -> route_id mappings from Postgres
  const [hcRes, routesRes] = await Promise.all([
    db.execute(sql`
      SELECT UPPER(headcode) AS headcode, route_id, COUNT(*)::int AS cnt
      FROM service_runs
      WHERE toc_code = 'XR' AND headcode IS NOT NULL AND route_id IS NOT NULL
      GROUP BY UPPER(headcode), route_id
      ORDER BY UPPER(headcode), cnt DESC
    `),
    db.execute(sql`
      SELECT id, origin_tiploc, dest_tiploc
      FROM routes
      ORDER BY id ASC
    `),
  ]);

  const routeByHeadcode = new Map<string, number>();
  for (const r of hcRes.rows as Array<Record<string, unknown>>) {
    const hc = String(r.headcode);
    if (!routeByHeadcode.has(hc)) {
      routeByHeadcode.set(hc, Number(r.route_id));
    }
  }

  const routeByPair = new Map<string, number>();
  for (const r of routesRes.rows as Array<Record<string, unknown>>) {
    const key = `${r.origin_tiploc}|${r.dest_tiploc}`;
    if (!routeByPair.has(key)) {
      routeByPair.set(key, Number(r.id));
    }
  }

  console.log(
    `[class345] Loaded ${routeByHeadcode.size} XR headcode mappings and ${routeByPair.size} route pairs`,
  );

  // 2. Find matching Class 345 FLU CSV files in GCS
  const keyFile = process.env.GCS_KEY_FILE?.trim();
  const storage = new Storage(keyFile ? { keyFilename: keyFile } : {});
  const [allFiles] = await storage.bucket(bucketName).getFiles();

  let targetFiles = allFiles
    .filter((f) => /Class 345 FLU loadweight\.csv$/i.test(f.name))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (fileLimit > 0) {
    targetFiles = targetFiles.slice(0, fileLimit);
  }

  console.log(`[class345] Found ${targetFiles.length} Class 345 FLU CSV files`);
  if (targetFiles.length === 0) {
    await closeDb();
    return;
  }

  const rollups = new Map<string, RollupAccum>();
  let totalRawRows = 0;
  let totalCalls = 0;
  let totalUpsertedRows = 0;

  for (const gcsFile of targetFiles) {
    const rl = readline.createInterface({
      input: gcsFile.createReadStream(),
      crlfDelay: Infinity,
    });

    type CallReading = {
      yearMonth: string;
      dow: number;
      slot30m: number;
      routeId: number;
      tiploc: string;
      tsSort: number;
      carPcts: number[];
      overallPct: number;
    };

    const fileCalls = new Map<string, CallReading>();
    let headerIdx: {
      unit: number;
      headcode: number;
      dt: number;
      loc: number;
      cars: number[];
    } | null = null;
    let fileRows = 0;
    let fileMinYm: string | null = null;

    for await (const line of rl) {
      if (!line.trim()) continue;
      const cols = parseCsvLine(line);
      if (!headerIdx) {
        const lower = cols.map((c) => c.trim().toLowerCase());
        const cars: number[] = [];
        for (let c = 1; c <= 9; c++) {
          const idx = lower.findIndex((h) => h.startsWith(`carriage ${c} load`));
          if (idx >= 0) cars.push(idx);
        }
        headerIdx = {
          unit: lower.indexOf("unit number"),
          headcode: lower.indexOf("headcode"),
          dt: lower.indexOf("datetime of reading"),
          loc: lower.indexOf("location"),
          cars,
        };
        if (headerIdx.cars.length !== 9) {
          throw new Error(
            `Unexpected carriage columns in ${gcsFile.name}: ${lower.join(",")}`,
          );
        }
        continue;
      }

      fileRows++;
      const unit = cols[headerIdx.unit]?.trim() ?? "";
      const hc = cols[headerIdx.headcode]?.trim().toUpperCase() ?? "";
      if (!unit || !PASSENGER_HEADCODE_RE.test(hc)) continue;

      const tiploc = mapLocationToTiploc(cols[headerIdx.loc] ?? "");
      if (!tiploc) continue;

      const parsedDt = parseReadingTimestamp(cols[headerIdx.dt] ?? "");
      if (!parsedDt) continue;

      const routeId =
        routeByHeadcode.get(hc) ??
        resolveFallbackRouteId(hc, tiploc, routeByPair);
      if (!routeId) continue;

      const carPcts: number[] = [];
      let sumPct = 0;
      let valid = true;
      for (let i = 0; i < 9; i++) {
        const ppl = Number(cols[headerIdx.cars[i]]);
        if (!Number.isFinite(ppl) || ppl < 0) {
          valid = false;
          break;
        }
        const pct = Math.max(
          0,
          Math.min(100, Math.round((ppl / CLASS_345_CAR_CAPACITY) * 100)),
        );
        carPcts.push(pct);
        sumPct += pct;
      }
      if (!valid) continue;

      if (!fileMinYm || parsedDt.yearMonth < fileMinYm) {
        fileMinYm = parsedDt.yearMonth;
      }

      const overallPct = Math.round(sumPct / 9);
      const callKey = `${parsedDt.dateStr}|${unit}|${hc}|${tiploc}|${parsedDt.slot30m}`;
      const existing = fileCalls.get(callKey);
      if (!existing || parsedDt.tsSort >= existing.tsSort) {
        fileCalls.set(callKey, {
          yearMonth: parsedDt.yearMonth,
          dow: parsedDt.dow,
          slot30m: parsedDt.slot30m,
          routeId,
          tiploc,
          tsSort: parsedDt.tsSort,
          carPcts,
          overallPct,
        });
      }
    }

    totalRawRows += fileRows;
    totalCalls += fileCalls.size;

    for (const c of fileCalls.values()) {
      const rKey = `${c.yearMonth}|${c.dow}|${c.slot30m}|${c.routeId}|${c.tiploc}`;
      let acc = rollups.get(rKey);
      if (!acc) {
        acc = {
          yearMonth: c.yearMonth,
          dow: c.dow,
          slot30m: c.slot30m,
          routeId: c.routeId,
          tiploc: c.tiploc,
          sampleCount: 0,
          sumPct: 0,
          highCount: 0,
          veryHighCount: 0,
          coachSumPct: new Array<number>(9).fill(0),
          coachSampleCnt: new Array<number>(9).fill(0),
          coachHighCnt: new Array<number>(9).fill(0),
        };
        rollups.set(rKey, acc);
      }
      acc.sampleCount += 1;
      acc.sumPct += c.overallPct;
      if (c.overallPct >= 70) acc.highCount += 1;
      if (c.overallPct >= 85) acc.veryHighCount += 1;
      for (let i = 0; i < 9; i++) {
        const p = c.carPcts[i];
        acc.coachSumPct[i] += p;
        acc.coachSampleCnt[i] += 1;
        if (p >= 70) acc.coachHighCnt[i] += 1;
      }
    }

    // Flush & evict completed months older than current file's earliest month
    let flushedCnt = 0;
    if (fileMinYm) {
      const toFlush: RollupAccum[] = [];
      for (const [key, b] of rollups.entries()) {
        if (b.yearMonth < fileMinYm) {
          toFlush.push(b);
          rollups.delete(key);
        }
      }
      if (toFlush.length > 0) {
        await flushRollupBuckets(toFlush);
        flushedCnt = toFlush.length;
        totalUpsertedRows += flushedCnt;
      }
    }

    console.log(
      `[class345] Streamed ${gcsFile.name}: ${fileRows.toLocaleString()} rows -> ${fileCalls.size.toLocaleString()} calls (flushed ${flushedCnt.toLocaleString()}, pending ${rollups.size.toLocaleString()})`,
    );
  }

  if (rollups.size > 0) {
    const remaining = Array.from(rollups.values());
    console.log(
      `[class345] Flushing final ${remaining.length.toLocaleString()} rollup buckets...`,
    );
    await flushRollupBuckets(remaining);
    totalUpsertedRows += remaining.length;
    rollups.clear();
  }

  console.log(
    `[class345] Done! Files=${targetFiles.length}, rawRows=${totalRawRows.toLocaleString()}, deduplicatedCalls=${totalCalls.toLocaleString()}, rollupRows=${totalUpsertedRows.toLocaleString()}`,
  );
  await closeDb();
}

main().catch((err) => {
  console.error("[class345] Fatal error:", err);
  process.exit(1);
});
