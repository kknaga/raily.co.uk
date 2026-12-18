#!/usr/bin/env python3
"""Stream-parse a GTR Passenger Loading .xlsx workbook with bounded memory.

Emits pre-aggregated TSV buckets to stdout:
  ym  dow  slot30m  toc  origCrs  destCrs  stnCrs  cars  samples  sumPct  highCnt  veryHighCnt
"""

from datetime import datetime, timedelta
import os
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

BRAND_TO_TOC = {
    "thameslink": "TL",
    "southern": "SN",
    "great northern": "GN",
    "gatwick express": "GX",
}

DOW_PREFIX_MAP = {
    "mon": 0,
    "tue": 1,
    "wed": 2,
    "thu": 3,
    "fri": 4,
    "sat": 5,
    "sun": 6,
}

EXCEL_EPOCH = datetime(1899, 12, 30)
COL_RE = re.compile(r"^([A-Z]+)")
TIME_RE = re.compile(r"^(\d{1,2}):(\d{2})(?::(\d{2}))?$")


def col_to_idx(ref: str) -> int:
    m = COL_RE.match(ref)
    if not m:
        return 0
    idx = 0
    for ch in m.group(1):
        idx = idx * 26 + (ord(ch) - 64)
    return idx - 1


def load_shared_strings(zf: zipfile.ZipFile) -> list[str]:
    if "xl/sharedStrings.xml" not in zf.namelist():
        return []
    sst: list[str] = []
    with zf.open("xl/sharedStrings.xml") as f:
        for _, elem in ET.iterparse(f, events=("end",)):
            if elem.tag.endswith("}si"):
                sst.append("".join(elem.itertext()))
                elem.clear()
    return sst


def parse_excel_date(raw: str) -> datetime | None:
    s = raw.strip()
    if not s:
        return None
    if re.match(r"^\d{4}-\d{2}-\d{2}", s):
        try:
            return datetime.strptime(s[:10], "%Y-%m-%d")
        except ValueError:
            return None
    try:
        serial = int(float(s))
        if serial < 30000 or serial > 70000:
            return None
        return EXCEL_EPOCH + timedelta(days=serial)
    except ValueError:
        return None


def parse_slot30m(raw: str) -> int | None:
    s = raw.strip()
    if not s:
        return None
    m = TIME_RE.match(s)
    if m:
        hh = int(m.group(1))
        mm = int(m.group(2))
        if 0 <= hh <= 23 and 0 <= mm <= 59:
            return hh * 2 + (1 if mm >= 30 else 0)
        return None
    try:
        val = float(s)
        frac = val % 1.0
        total_min = int(round(frac * 1440)) % 1440
        return total_min // 30
    except ValueError:
        return None


def parse_dow(day_of_count: str, dt: datetime) -> int:
    s = day_of_count.strip().lower()
    if "-" in s:
        s = s.split("-", 1)[1].strip()
    if len(s) >= 3 and s[:3] in DOW_PREFIX_MAP:
        return DOW_PREFIX_MAP[s[:3]]
    return dt.weekday()


def parse_num(raw: str) -> float | None:
    s = raw.strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def main() -> int:
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: parse-gtr-xlsx.py <xlsx_path>\n")
        return 1

    xlsx_path = sys.argv[1]
    agg: dict[tuple[str, int, int, str, str, str, str, int], list[object]] = {}
    total_rows = 0
    valid_rows = 0

    with zipfile.ZipFile(xlsx_path) as zf:
        sst = load_shared_strings(zf)
        sheets = sorted(
            [
                n
                for n in zf.namelist()
                if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")
            ],
            key=lambda n: int(re.search(r"sheet(\d+)\.xml$", n).group(1))
            if re.search(r"sheet(\d+)\.xml$", n)
            else 0,
        )

        for sheet_name in sheets:
            col_map: dict[str, int] | None = None
            with zf.open(sheet_name) as f:
                for _, elem in ET.iterparse(f, events=("end",)):
                    if not elem.tag.endswith("}row"):
                        continue

                    row_vals: dict[int, str] = {}
                    for c in elem:
                        if not c.tag.endswith("}c"):
                            continue
                        ci = col_to_idx(c.attrib.get("r", ""))
                        t = c.attrib.get("t", "")
                        val = ""
                        if t == "inlineStr":
                            val = "".join(c.itertext())
                        else:
                            v_el = next((ch for ch in c if ch.tag.endswith("}v")), None)
                            if v_el is not None and v_el.text is not None:
                                if t == "s":
                                    idx = int(v_el.text)
                                    val = sst[idx] if 0 <= idx < len(sst) else ""
                                else:
                                    val = v_el.text
                        row_vals[ci] = val
                    elem.clear()

                    if col_map is None:
                        hdrs = {
                            val.strip().lower(): ci
                            for ci, val in row_vals.items()
                            if val.strip()
                        }
                        if "train operator brand" in hdrs and "station crs" in hdrs:
                            col_map = hdrs
                        continue

                    total_rows += 1

                    brand = row_vals.get(col_map.get("train operator brand", -1), "").strip().lower()
                    toc = BRAND_TO_TOC.get(brand)
                    if not toc:
                        continue

                    stn_crs = row_vals.get(col_map.get("station crs", -1), "").strip().upper()
                    orig_crs = row_vals.get(col_map.get("origin of service crs", -1), "").strip().upper()
                    dest_crs = row_vals.get(col_map.get("destination of service crs", -1), "").strip().upper()
                    if len(stn_crs) != 3 or len(orig_crs) != 3 or len(dest_crs) != 3:
                        continue
                    if stn_crs == dest_crs:
                        continue

                    cnt_raw = parse_num(row_vals.get(col_map.get("number of counts", -1), ""))
                    if cnt_raw is None or cnt_raw <= 0:
                        continue
                    samples = max(1, int(round(cnt_raw)))

                    dt = parse_excel_date(row_vals.get(col_map.get("date", -1), ""))
                    if dt is None:
                        continue

                    slot30m = parse_slot30m(
                        row_vals.get(col_map.get("station scheduled arrival time", -1), "")
                    )
                    if slot30m is None:
                        slot30m = parse_slot30m(
                            row_vals.get(col_map.get("station scheduled arrival datetime", -1), "")
                        )
                    if slot30m is None:
                        continue

                    std_cap = parse_num(row_vals.get(col_map.get("standard seating capacity", -1), "")) or 0.0
                    stand_cap = parse_num(row_vals.get(col_map.get("maximum standing capacity", -1), "")) or 0.0
                    fc_cap = parse_num(row_vals.get(col_map.get("first class seating capacity", -1), "")) or 0.0
                    total_cap = std_cap + stand_cap + fc_cap
                    total_load = parse_num(row_vals.get(col_map.get("total load", -1), ""))

                    pct_float: float | None = None
                    if total_cap > 0 and total_load is not None and total_load >= 0:
                        pct_float = (total_load / total_cap) * 100.0
                    else:
                        raw_pct = row_vals.get(col_map.get("total load %", -1), "").strip()
                        if raw_pct.endswith("%"):
                            pct_float = parse_num(raw_pct[:-1])
                        elif raw_pct:
                            v = parse_num(raw_pct)
                            if v is not None:
                                pct_float = v * 100.0 if v <= 2.0 else v

                    if pct_float is None or pct_float < 0:
                        continue

                    pct = max(0, min(100, int(round(pct_float))))
                    cars_num = parse_num(row_vals.get(col_map.get("number of cars", -1), ""))
                    cars = int(round(cars_num)) if cars_num and 1 <= cars_num <= 16 else 0

                    dow = parse_dow(
                        row_vals.get(col_map.get("day of count", -1), ""),
                        dt,
                    )
                    ym = dt.strftime("%Y-%m")
                    hc = row_vals.get(col_map.get("train id", -1), "").strip().upper()

                    key = (ym, dow, slot30m, toc, orig_crs, dest_crs, stn_crs, cars)
                    bucket = agg.get(key)
                    hi = samples if pct >= 70 else 0
                    vhi = samples if pct >= 85 else 0
                    if bucket is None:
                        agg[key] = [samples, pct * samples, hi, vhi, hc]
                    else:
                        bucket[0] = int(bucket[0]) + samples
                        bucket[1] = int(bucket[1]) + pct * samples
                        bucket[2] = int(bucket[2]) + hi
                        bucket[3] = int(bucket[3]) + vhi
                        if not bucket[4] and hc:
                            bucket[4] = hc
                    valid_rows += 1

    out = sys.stdout
    for (ym, dow, slot30m, toc, orig_crs, dest_crs, stn_crs, cars), b in agg.items():
        out.write(
            f"{ym}\t{dow}\t{slot30m}\t{toc}\t{orig_crs}\t{dest_crs}\t{stn_crs}\t{cars}\t{b[0]}\t{b[1]}\t{b[2]}\t{b[3]}\t{b[4]}\n"
        )
    out.flush()
    sys.stderr.write(
        f"[parse-gtr] {os.path.basename(xlsx_path)}: rawRows={total_rows}, validRows={valid_rows}, buckets={len(agg)}\n"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
