#!/usr/bin/env python3
"""Stream-parse an SWR Passenger Loadings .xlsx workbook with bounded memory.

Emits pre-aggregated TSV buckets to stdout:
  ym  dow  slot30m  SW  origTiploc  destTiploc  locTiploc  cars  samples  sumPct  highCnt  veryHighCnt  hc
"""

from datetime import datetime, timedelta
import os
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

DOW_PREFIX_MAP = {
    "mon": 0,
    "tue": 1,
    "wed": 2,
    "thu": 3,
    "fri": 4,
    "sat": 5,
    "sun": 6,
}

MONTH_MAP = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
}

COL_RE = re.compile(r"^([A-Z]+)")
TIME_RE = re.compile(r"^(\d{1,2}):(\d{2})(?::(\d{2}))?$")
DATE_RANGE_RE = re.compile(
    r"(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\s+(\d{4})\s*[-–]\s*"
    r"(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\s+(\d{4})",
    re.IGNORECASE,
)
RAIL_PERIOD_RE = re.compile(r"RY(\d{2})\s*P(\d{1,2})", re.IGNORECASE)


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


def resolve_sheet_paths(zf: zipfile.ZipFile) -> tuple[str | None, str | None]:
    """Locate Notes and Loadings Data worksheet XML paths via workbook.xml + rels."""
    notes_path: str | None = None
    data_path: str | None = None
    try:
        rels_map: dict[str, str] = {}
        if "xl/_rels/workbook.xml.rels" in zf.namelist():
            rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
            for rel in rels_root:
                rid = rel.attrib.get("Id")
                target = rel.attrib.get("Target", "")
                if rid and target:
                    norm = target.lstrip("/")
                    if not norm.startswith("xl/"):
                        norm = f"xl/{norm}"
                    rels_map[rid] = norm

        wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
        for elem in wb_root.iter():
            if not elem.tag.endswith("}sheet"):
                continue
            name = (elem.attrib.get("name") or "").strip().lower()
            rid = None
            for k, v in elem.attrib.items():
                if k.endswith("}id") or k == "id":
                    rid = v
                    break
            target = rels_map.get(rid or "")
            if not target or target not in zf.namelist():
                continue
            if "note" in name and notes_path is None:
                notes_path = target
            elif ("loading" in name or "data" in name) and data_path is None:
                data_path = target
    except Exception:
        pass

    if notes_path is None and "xl/worksheets/sheet1.xml" in zf.namelist():
        notes_path = "xl/worksheets/sheet1.xml"
    if data_path is None and "xl/worksheets/sheet2.xml" in zf.namelist():
        data_path = "xl/worksheets/sheet2.xml"
    return notes_path, data_path


def extract_row_vals(elem: ET.Element, sst: list[str]) -> dict[int, str]:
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
    return row_vals


def parse_rail_period(text: str) -> tuple[int, int] | None:
    m = RAIL_PERIOD_RE.search(text)
    if not m:
        return None
    ry = int(m.group(1))
    period = int(m.group(2))
    if period < 1 or period > 13:
        return None
    return (ry, period)


def fallback_midpoint_from_rail_period(ry: int, period: int) -> datetime:
    start_year = 2000 + ry - 1
    ry_start = datetime(start_year, 4, 1)
    return ry_start + timedelta(days=(period - 1) * 28 + 14)


def parse_midpoint_ym_from_notes(
    zf: zipfile.ZipFile,
    notes_path: str | None,
    sst: list[str],
    expected_period: tuple[int, int] | None = None,
) -> str | None:
    if not notes_path or notes_path not in zf.namelist():
        return None
    expected_mid = (
        fallback_midpoint_from_rail_period(*expected_period)
        if expected_period is not None
        else None
    )
    with zf.open(notes_path) as f:
        seen_rows = 0
        for _, elem in ET.iterparse(f, events=("end",)):
            if not elem.tag.endswith("}row"):
                continue
            row_vals = extract_row_vals(elem, sst)
            elem.clear()
            seen_rows += 1
            for text in row_vals.values():
                m = DATE_RANGE_RE.search(text)
                if not m:
                    continue
                notes_period = parse_rail_period(text)
                if (
                    expected_period is not None
                    and notes_period is not None
                    and notes_period != expected_period
                ):
                    sys.stderr.write(
                        f"[parse-swr] Ignoring Notes period mismatch: notes={notes_period}, expected={expected_period}, text={text!r}\n"
                    )
                    continue
                d1, m1_str, y1 = int(m.group(1)), m.group(2)[:3].lower(), int(m.group(3))
                d2, m2_str, y2 = int(m.group(4)), m.group(5)[:3].lower(), int(m.group(6))
                m1 = MONTH_MAP.get(m1_str)
                m2 = MONTH_MAP.get(m2_str)
                if not m1 or not m2:
                    continue
                try:
                    dt1 = datetime(y1, m1, d1)
                    dt2 = datetime(y2, m2, d2)
                    span_days = (dt2 - dt1).days
                    if span_days <= 0 or span_days > 45:
                        sys.stderr.write(
                            f"[parse-swr] Ignoring invalid Notes date span ({span_days}d): {text!r}\n"
                        )
                        continue
                    mid = dt1 + (dt2 - dt1) / 2
                    if expected_mid is not None and abs((mid - expected_mid).days) > 45:
                        sys.stderr.write(
                            f"[parse-swr] Ignoring Notes midpoint {mid.strftime('%Y-%m-%d')} far from expected {expected_mid.strftime('%Y-%m-%d')}: {text!r}\n"
                        )
                        continue
                    return mid.strftime("%Y-%m")
                except ValueError:
                    continue
            if seen_rows >= 15:
                break
    return None


def fallback_ym_from_rail_period(text: str) -> str | None:
    parsed = parse_rail_period(text)
    if parsed is None:
        return None
    return fallback_midpoint_from_rail_period(*parsed).strftime("%Y-%m")


def parse_slot30m(raw: str) -> int | None:
    s = raw.strip()
    if not s:
        return None
    m = TIME_RE.match(s)
    if m:
        hh = int(m.group(1))
        mm = int(m.group(2))
        if 0 <= hh <= 29 and 0 <= mm <= 59:
            return (hh % 24) * 2 + (1 if mm >= 30 else 0)
        return None
    try:
        val = float(s)
        frac = val % 1.0
        total_min = int(round(frac * 1440)) % 1440
        return total_min // 30
    except ValueError:
        return None


def parse_dow(raw: str) -> int | None:
    s = raw.strip().lower()
    if len(s) >= 3 and s[:3] in DOW_PREFIX_MAP:
        return DOW_PREFIX_MAP[s[:3]]
    return None


def parse_num(raw: str) -> float | None:
    s = raw.strip()
    if not s or s == "-":
        return None
    try:
        return float(s)
    except ValueError:
        return None


def main() -> int:
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: parse-swr-xlsx.py <xlsx_path> [source_name]\n")
        return 1

    xlsx_path = sys.argv[1]
    source_name = sys.argv[2] if len(sys.argv) >= 3 else os.path.basename(xlsx_path)
    expected_period = parse_rail_period(source_name) or parse_rail_period(
        os.path.basename(xlsx_path)
    )
    agg: dict[tuple[str, int, int, str, str, str, int], list[object]] = {}
    total_rows = 0
    valid_rows = 0

    with zipfile.ZipFile(xlsx_path) as zf:
        sst = load_shared_strings(zf)
        notes_path, data_path = resolve_sheet_paths(zf)
        ym = parse_midpoint_ym_from_notes(zf, notes_path, sst, expected_period)
        if not ym and expected_period is not None:
            ym = fallback_midpoint_from_rail_period(*expected_period).strftime("%Y-%m")
            sys.stderr.write(
                f"[parse-swr] Using rail-period fallback ym={ym} for {os.path.basename(source_name)}\n"
            )

        if not data_path or data_path not in zf.namelist():
            sys.stderr.write(f"[parse-swr] No Loadings Data sheet found in {xlsx_path}\n")
            return 1

        header_row0: dict[int, str] | None = None
        col_map: dict[str, int] | None = None

        with zf.open(data_path) as f:
            for _, elem in ET.iterparse(f, events=("end",)):
                if not elem.tag.endswith("}row"):
                    continue

                row_vals = extract_row_vals(elem, sst)
                elem.clear()

                if col_map is None:
                    if header_row0 is None:
                        lower_vals = {
                            ci: v.strip().lower() for ci, v in row_vals.items() if v.strip()
                        }
                        if "origin" in lower_vals.values() and "destination" in lower_vals.values():
                            header_row0 = lower_vals
                        continue
                    else:
                        merged: dict[str, int] = {}
                        for ci, name in header_row0.items():
                            merged[name] = ci
                        for ci, raw_v in row_vals.items():
                            name = raw_v.strip().lower()
                            if name:
                                merged[name] = ci
                        col_map = merged
                        continue

                total_rows += 1

                row_ym = ym
                if not row_ym:
                    rp = row_vals.get(col_map.get("rail period", -1), "")
                    row_ym = fallback_ym_from_rail_period(rp)
                if not row_ym:
                    continue

                dep_raw = row_vals.get(col_map.get("dep", -1), "").strip()
                if not dep_raw:
                    continue

                slot30m = parse_slot30m(dep_raw)
                if slot30m is None:
                    continue

                dow_ci = col_map.get("odt", col_map.get("calendar day", -1))
                dow = parse_dow(row_vals.get(dow_ci, ""))
                if dow is None:
                    continue

                orig_tpl = row_vals.get(col_map.get("origin", -1), "").strip().upper()
                dest_tpl = row_vals.get(col_map.get("destination", -1), "").strip().upper()
                loc_tpl = row_vals.get(col_map.get("location", -1), "").strip().upper()
                if len(orig_tpl) < 3 or len(dest_tpl) < 3 or len(loc_tpl) < 3:
                    continue

                pct_total_raw = row_vals.get(col_map.get("% of total capacity", -1), "").strip()
                pct_float: float | None = None
                if pct_total_raw and pct_total_raw != "-":
                    if pct_total_raw.endswith("%"):
                        pct_float = parse_num(pct_total_raw[:-1])
                    else:
                        v = parse_num(pct_total_raw)
                        if v is not None:
                            pct_float = v * 100.0 if v <= 2.0 else v

                if pct_float is None:
                    avg_ci = col_map.get(
                        "average train load",
                        col_map.get("average train load on departure", -1),
                    )
                    avg_load = parse_num(row_vals.get(avg_ci, ""))
                    cap = parse_num(row_vals.get(col_map.get("capacity", -1), ""))
                    if avg_load is not None and avg_load >= 0 and cap is not None and cap > 0:
                        pct_float = (avg_load / cap) * 100.0

                if pct_float is None or pct_float < 0:
                    continue

                pct = max(0, min(100, int(round(pct_float))))

                readings_raw = parse_num(row_vals.get(col_map.get("number of readings", -1), ""))
                samples = max(1, int(round(readings_raw))) if readings_raw and readings_raw > 0 else 1

                cars_num = parse_num(row_vals.get(col_map.get("car count", -1), ""))
                cars = int(round(cars_num)) if cars_num and 1 <= cars_num <= 16 else 0

                hc = row_vals.get(col_map.get("headcode", -1), "").strip().upper()

                key = (row_ym, dow, slot30m, orig_tpl, dest_tpl, loc_tpl, cars)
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
    for (row_ym, dow, slot30m, orig_tpl, dest_tpl, loc_tpl, cars), b in agg.items():
        out.write(
            f"{row_ym}\t{dow}\t{slot30m}\tSW\t{orig_tpl}\t{dest_tpl}\t{loc_tpl}\t{cars}\t{b[0]}\t{b[1]}\t{b[2]}\t{b[3]}\t{b[4]}\n"
        )
    out.flush()
    sys.stderr.write(
        f"[parse-swr] {os.path.basename(xlsx_path)} (ym={ym}): rawRows={total_rows}, validRows={valid_rows}, buckets={len(agg)}\n"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
