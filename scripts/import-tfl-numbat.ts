import "dotenv/config";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { stationCrowdingProfiles } from "@/db/schema";
import { getAllNationalRailStations } from "@/lib/rail/stations";
import { TFL_STATION_MAPPINGS } from "@/lib/rail/tfl-naptan-map";

const NUMBAT_FILES: Array<{ dowGroup: string; url: string }> = [
  {
    dowGroup: "mon",
    url: "https://s3-eu-west-1.amazonaws.com/crowding.data.tfl.gov.uk/NUMBAT/NUMBAT%202025/NBT25MON_Outputs.xlsx",
  },
  {
    dowGroup: "twt",
    url: "https://s3-eu-west-1.amazonaws.com/crowding.data.tfl.gov.uk/NUMBAT/NUMBAT%202025/NBT25TWT_Outputs.xlsx",
  },
  {
    dowGroup: "fri",
    url: "https://s3-eu-west-1.amazonaws.com/crowding.data.tfl.gov.uk/NUMBAT/NUMBAT%202025/NBT25FRI_Outputs.xlsx",
  },
  {
    dowGroup: "sat",
    url: "https://s3-eu-west-1.amazonaws.com/crowding.data.tfl.gov.uk/NUMBAT/NUMBAT%202025/NBT25SAT_Outputs.xlsx",
  },
  {
    dowGroup: "sun",
    url: "https://s3-eu-west-1.amazonaws.com/crowding.data.tfl.gov.uk/NUMBAT/NUMBAT%202025/NBT25SUN_Outputs.xlsx",
  },
];

const PYTHON_EXTRACT = `
import sys, json, zipfile, xml.etree.ElementTree as ET
NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
REL_NS = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
xlsx_path = sys.argv[1]
target_sheets = set(sys.argv[2].split(','))

def col_idx(ref):
    i = 0
    for ch in ref:
        if ch.isalpha():
            i = i * 26 + (ord(ch.upper()) - 64)
        else:
            break
    return i - 1

with zipfile.ZipFile(xlsx_path) as z:
    ss = [''.join(si.itertext()) for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall(f'{NS}si')]
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    rel_map = {r.attrib['Id']: r.attrib['Target'] for r in rels}
    out = {}
    for s in wb.iter(f'{NS}sheet'):
        name = s.attrib['name']
        if name not in target_sheets:
            continue
        rid = s.attrib[f'{REL_NS}id']
        target = 'xl/' + rel_map[rid].lstrip('/')
        if target.startswith('xl/xl/'):
            target = target[3:]
        root = ET.fromstring(z.read(target))
        rows = []
        for r_idx, row in enumerate(root.findall(f'.//{NS}row')):
            vals = {}
            for c in row.findall(f'{NS}c'):
                idx = col_idx(c.attrib.get('r', 'A1'))
                t = c.attrib.get('t')
                v = c.find(f'{NS}v')
                val = v.text if v is not None else ''
                if t == 's' and val:
                    val = ss[int(val)]
                vals[idx] = val
            if not vals:
                continue
            max_i = max(vals.keys())
            arr = [vals.get(k, '') for k in range(max_i + 1)]
            rows.append(arr)
        out[name] = rows
    print(json.dumps(out))
`;

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^london\s+/, "")
    .replace(/\s+(el|lu|underground|dlr)$/i, "")
    .replace(/['’]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function buildStationNameLookup(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const add = (key: string, tiplocs: string[]) => {
    const norm = normalizeName(key);
    if (!norm) return;
    const prev = map.get(norm) ?? [];
    for (const t of tiplocs) {
      if (!prev.includes(t)) prev.push(t);
    }
    map.set(norm, prev);
  };

  for (const m of TFL_STATION_MAPPINGS) {
    add(m.name, m.tiplocs);
    for (const n of m.numbatNames) add(n, m.tiplocs);
  }
  for (const st of getAllNationalRailStations()) {
    add(st.name, [st.tiploc]);
  }
  return map;
}

function parseSheetFlows(
  rows: string[][],
  stationLookup: Map<string, string[]>,
): Map<string, Map<number, number>> {
  // Returns tiploc -> (slot15m -> flowCount)
  const result = new Map<string, Map<number, number>>();
  if (rows.length < 4) return result;

  // Row 1 contains qhr numbers (e.g. 21..96), Row 2 has column headers
  const qhrRow = rows[1] ?? [];
  const headerRow = rows[2] ?? [];
  const stationCol = headerRow.findIndex((h) => h.trim().toLowerCase() === "station");
  const modeCol = headerRow.findIndex((h) => h.trim().toLowerCase() === "mode");
  if (stationCol < 0) return result;

  const qhrCols: Array<{ col: number; slot15m: number }> = [];
  for (let c = 0; c < qhrRow.length; c++) {
    const qhr = Number.parseInt(qhrRow[c] ?? "", 10);
    if (Number.isFinite(qhr) && qhr >= 1 && qhr <= 120) {
      // qhr=1 is 00:00-00:15 (slot 0), qhr=21 is 05:00-05:15 (slot 20); wrap >96 into 0..95
      const slot15m = (qhr - 1) % 96;
      qhrCols.push({ col: c, slot15m });
    }
  }

  for (let r = 3; r < rows.length; r++) {
    const row = rows[r];
    const stationName = row[stationCol]?.trim();
    if (!stationName) continue;
    const mode = modeCol >= 0 ? (row[modeCol]?.trim().toUpperCase() ?? "") : "";
    if (mode === "TRAM" || mode === "IFS" || mode === "BUS") continue;

    const tiplocs = stationLookup.get(normalizeName(stationName));
    if (!tiplocs || tiplocs.length === 0) continue;

    for (const { col, slot15m } of qhrCols) {
      const val = Number.parseFloat(row[col] ?? "");
      if (!Number.isFinite(val) || val <= 0) continue;
      for (const tpl of tiplocs) {
        let slotMap = result.get(tpl);
        if (!slotMap) {
          slotMap = new Map<number, number>();
          result.set(tpl, slotMap);
        }
        slotMap.set(slot15m, (slotMap.get(slot15m) ?? 0) + val);
      }
    }
  }

  return result;
}

async function run(): Promise<void> {
  const stationLookup = buildStationNameLookup();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raily-numbat-"));

  try {
    let totalRows = 0;

    for (const file of NUMBAT_FILES) {
      const localPath = path.join(tmpDir, `${file.dowGroup}.xlsx`);
      console.log(`[numbat] Downloading ${file.dowGroup.toUpperCase()} workbook...`);
      const res = await fetch(file.url);
      if (!res.ok) {
        console.warn(`[numbat] Failed to download ${file.url}: ${res.status}`);
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(localPath, buf);

      console.log(`[numbat] Parsing ${file.dowGroup.toUpperCase()} Station_Boarders & Station_Alighters...`);
      const rawJson = execFileSync(
        "python3",
        ["-c", PYTHON_EXTRACT, localPath, "Station_Boarders,Station_Alighters"],
        { maxBuffer: 128 * 1024 * 1024 },
      ).toString("utf8");

      const sheets = JSON.parse(rawJson) as Record<string, string[][]>;
      const boarders = parseSheetFlows(sheets.Station_Boarders ?? [], stationLookup);
      const alighters = parseSheetFlows(sheets.Station_Alighters ?? [], stationLookup);

      const allTiplocs = new Set<string>([...boarders.keys(), ...alighters.keys()]);
      const rowsToInsert: Array<{
        source: string;
        periodKey: string;
        dowGroup: string;
        slot15m: number;
        tiploc: string;
        sampleCount: number;
        avgCrowdingPct: number;
        peakCrowdingPct: number;
        boardersAvg: number;
        alightersAvg: number;
        updatedAt: Date;
      }> = [];

      for (const tpl of allTiplocs) {
        const bMap = boarders.get(tpl);
        const aMap = alighters.get(tpl);
        let maxTotal = 0;
        for (let s = 0; s < 96; s++) {
          const total = (bMap?.get(s) ?? 0) + (aMap?.get(s) ?? 0);
          if (total > maxTotal) maxTotal = total;
        }
        if (maxTotal <= 0) continue;

        for (let s = 0; s < 96; s++) {
          const bVal = bMap?.get(s) ?? 0;
          const aVal = aMap?.get(s) ?? 0;
          const total = bVal + aVal;
          if (total <= 0) continue;
          const pct = Math.min(100, Math.round((total / maxTotal) * 100));
          rowsToInsert.push({
            source: "tfl_numbat",
            periodKey: "NUMBAT-2025",
            dowGroup: file.dowGroup,
            slot15m: s,
            tiploc: tpl,
            sampleCount: 1,
            avgCrowdingPct: pct,
            peakCrowdingPct: pct,
            boardersAvg: Math.round(bVal),
            alightersAvg: Math.round(aVal),
            updatedAt: new Date(),
          });
        }
      }

      await db.transaction(async (tx) => {
        await tx.execute(sql`
          DELETE FROM station_crowding_profiles
          WHERE source = 'tfl_numbat'
            AND period_key = 'NUMBAT-2025'
            AND dow_group = ${file.dowGroup}
        `);
        for (let i = 0; i < rowsToInsert.length; i += 400) {
          await tx
            .insert(stationCrowdingProfiles)
            .values(rowsToInsert.slice(i, i + 400))
            .onConflictDoNothing();
        }
      });

      totalRows += rowsToInsert.length;
      console.log(
        `[numbat] Imported ${rowsToInsert.length} 15-min slots across ${allTiplocs.size} TIPLOCs for ${file.dowGroup.toUpperCase()}.`,
      );
      fs.unlinkSync(localPath);
    }

    console.log(`[numbat] Done. Total 15-min station slots imported: ${totalRows}.`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await closeDb();
  }
}

run().catch(async (err) => {
  console.error("[numbat] Import failed:", err);
  await closeDb();
  process.exit(1);
});
