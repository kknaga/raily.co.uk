export type SavedRailItem =
  | { kind: "station"; code: string; name: string }
  | {
      kind: "journey";
      fromCode: string;
      fromName: string;
      toCode: string;
      toName: string;
      isDefault?: boolean;
    };

export interface SavedTrip {
  id: string;
  uid: string;
  depTimeHm: string;
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  tocCode?: string;
  operatorShortName?: string;
  trainOriginName?: string;
  trainDestName?: string;
  savedAt: number;
}

export interface SavedTripSpec {
  uid: string;
  fromCode: string;
  toCode: string;
  depTimeHm: string;
}

export type SavedJourneyItem = Extract<SavedRailItem, { kind: "journey" }>;

export type TimeSlotCounts = [number, number, number, number];

export interface VisitedRailEntry {
  item: SavedRailItem;
  visits: number;
  lastVisitedAt: number;
  score?: number;
  lastCountedAt?: number;
  slotCounts?: TimeSlotCounts;
}

export type HomeCorridorSource = "saved" | "pinned_service" | "frecency";

export interface HomeCorridorEntry {
  key: string;
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  source: HomeCorridorSource;
  isSaved: boolean;
  isDefault: boolean;
  pinnedServiceCount: number;
  visits: number;
  frecencyScore: number;
  lastVisitedAt: number | null;
}

export interface FrecencyCookieEntry {
  fromCode: string;
  toCode: string;
  flags: 0 | 1 | 2;
  visits: number;
  score: number;
  lastVisitedAt: number;
  slotCounts?: TimeSlotCounts;
}

export interface HomeLineEntry {
  item: SavedRailItem;
  isPinned: boolean;
  isDefault: boolean;
  visits: number;
}

export type HomeCommuteCookie =
  | { kind: "corridor"; fromCode: string; toCode: string }
  | { kind: "station"; code: string };

const STORAGE_KEY_V2 = "raily:saved:v2";
const STORAGE_KEY_V1 = "raily:saved:v1";
const VISITS_STORAGE_KEY = "raily:visits:v1";
export const TRIPS_STORAGE_KEY = "raily:saved-trips:v1";
export const SELECTED_CORRIDOR_STORAGE_KEY = "raily:selected-corridor:v1";
export const SELECTED_CORRIDOR_SLOTS_STORAGE_KEY =
  "raily:selected-corridor-slots:v1";
const MAX_ITEMS = 8;
const MAX_VISITS = 24;
const MAX_VISITED_JOURNEYS = 12;
const MAX_VISITED_STATIONS = 12;
const MAX_FRECENCY_COOKIE_ENTRIES = 6;
const MAX_TRIPS = 12;
const MAX_COOKIE_TRIPS = 12;
export const COMMUTE_COOKIE_NAME = "raily_commute";
export const FRECENCY_COOKIE_NAME = "raily_frecency";
export const TRIPS_COOKIE_NAME = "raily_trips";
export const SELECTED_CORRIDOR_COOKIE_NAME = "raily_selected_corridor";
export const SELECTED_CORRIDOR_SLOTS_COOKIE_NAME = "raily_corridor_slots";
export const SAVED_CHANGE_EVENT = "raily:saved-change";
export const FRECENCY_HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1000;
export const VISIT_COOLDOWN_MS = 15 * 60 * 1000;

export function buildCorridorSlug(fromName: string, toName: string): string {
  const slugify = (text: string) =>
    text
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  return `${slugify(fromName)}-to-${slugify(toName)}`;
}

export function savedItemKey(item: SavedRailItem): string {
  return item.kind === "station"
    ? `s:${item.code.toUpperCase()}`
    : `j:${item.fromCode.toUpperCase()}:${item.toCode.toUpperCase()}`;
}

function isValidItem(x: unknown): x is SavedRailItem {
  if (typeof x !== "object" || x === null) return false;
  const obj = x as Record<string, unknown>;
  if (obj.kind === "station") {
    return typeof obj.code === "string" && typeof obj.name === "string";
  }
  if (obj.kind === "journey") {
    return (
      typeof obj.fromCode === "string" &&
      typeof obj.fromName === "string" &&
      typeof obj.toCode === "string" &&
      typeof obj.toName === "string"
    );
  }
  return false;
}

function sanitizeSlotCounts(x: unknown): TimeSlotCounts | undefined {
  if (!Array.isArray(x) || x.length !== 4) return undefined;
  const nums = x.map((v) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : NaN,
  );
  if (nums.some((n) => Number.isNaN(n))) return undefined;
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isValidVisitedEntry(x: unknown): x is VisitedRailEntry {
  if (typeof x !== "object" || x === null) return false;
  const obj = x as Record<string, unknown>;
  return (
    isValidItem(obj.item) &&
    typeof obj.visits === "number" &&
    Number.isFinite(obj.visits) &&
    obj.visits >= 1 &&
    typeof obj.lastVisitedAt === "number" &&
    Number.isFinite(obj.lastVisitedAt)
  );
}

function normalizeVisitedEntry(entry: VisitedRailEntry): VisitedRailEntry {
  const score =
    typeof entry.score === "number" &&
    Number.isFinite(entry.score) &&
    entry.score > 0
      ? entry.score
      : undefined;
  const lastCountedAt =
    typeof entry.lastCountedAt === "number" &&
    Number.isFinite(entry.lastCountedAt)
      ? entry.lastCountedAt
      : undefined;
  const slotCounts = sanitizeSlotCounts(entry.slotCounts);
  return {
    item: entry.item,
    visits: entry.visits,
    lastVisitedAt: entry.lastVisitedAt,
    ...(score !== undefined ? { score } : {}),
    ...(lastCountedAt !== undefined ? { lastCountedAt } : {}),
    ...(slotCounts !== undefined ? { slotCounts } : {}),
  };
}

const UK_HOUR_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  hour12: false,
});

export function getUkTimeSlot(nowMs = Date.now()): 0 | 1 | 2 | 3 {
  const raw = UK_HOUR_FORMATTER.format(new Date(nowMs));
  const parsed = Number.parseInt(raw, 10);
  const hour = parsed === 24 ? 0 : parsed;
  if (hour >= 5 && hour <= 10) return 0;
  if (hour >= 11 && hour <= 15) return 1;
  if (hour >= 16 && hour <= 21) return 2;
  return 3;
}

export function computeDecayedBaseScore(
  entry: Pick<VisitedRailEntry, "visits" | "lastVisitedAt" | "score">,
  nowMs = Date.now(),
): number {
  const base =
    typeof entry.score === "number" &&
    Number.isFinite(entry.score) &&
    entry.score > 0
      ? entry.score
      : Math.max(1, entry.visits);
  const ageMs = Math.max(0, nowMs - entry.lastVisitedAt);
  return base * Math.pow(0.5, ageMs / FRECENCY_HALF_LIFE_MS);
}

export function computeFrecencyScore(
  entry: Pick<VisitedRailEntry, "visits" | "lastVisitedAt" | "score" | "slotCounts">,
  nowMs = Date.now(),
): number {
  const decayed = computeDecayedBaseScore(entry, nowMs);
  const slots = entry.slotCounts;
  if (!slots) return decayed;
  const totalSlots = slots[0] + slots[1] + slots[2] + slots[3];
  if (totalSlots < 2) return decayed;
  const currentSlot = getUkTimeSlot(nowMs);
  return decayed * (1 + 0.35 * (slots[currentSlot] / totalSlots));
}

export function applyRailVisit(
  current: VisitedRailEntry[],
  item: SavedRailItem,
  nowMs = Date.now(),
): VisitedRailEntry[] {
  const key = savedItemKey(item);
  const existing = current.find((v) => savedItemKey(v.item) === key);
  const rest = current.filter((v) => savedItemKey(v.item) !== key);

  const decayed = existing ? computeDecayedBaseScore(existing, nowMs) : 0;
  const shouldCount =
    !existing ||
    nowMs - (existing.lastCountedAt ?? existing.lastVisitedAt) >=
      VISIT_COOLDOWN_MS;
  const prevSlots: TimeSlotCounts = existing?.slotCounts
    ? [...existing.slotCounts]
    : [0, 0, 0, 0];

  let nextEntry: VisitedRailEntry;
  if (shouldCount) {
    const slot = getUkTimeSlot(nowMs);
    prevSlots[slot] += 1;
    nextEntry = {
      item,
      visits: (existing?.visits ?? 0) + 1,
      lastVisitedAt: nowMs,
      score: decayed + 1,
      lastCountedAt: nowMs,
      slotCounts: prevSlots,
    };
  } else {
    nextEntry = {
      item,
      visits: existing.visits,
      lastVisitedAt: nowMs,
      score: Math.max(decayed, 0.01),
      lastCountedAt: existing.lastCountedAt ?? existing.lastVisitedAt,
      ...(existing.slotCounts ? { slotCounts: prevSlots } : {}),
    };
  }

  const all = [nextEntry, ...rest];
  const sortByFrecency = (a: VisitedRailEntry, b: VisitedRailEntry) =>
    computeFrecencyScore(b, nowMs) - computeFrecencyScore(a, nowMs) ||
    b.lastVisitedAt - a.lastVisitedAt;

  const journeys = all
    .filter((v) => v.item.kind === "journey")
    .sort(sortByFrecency)
    .slice(0, MAX_VISITED_JOURNEYS);
  const stations = all
    .filter((v) => v.item.kind === "station")
    .sort(sortByFrecency)
    .slice(0, MAX_VISITED_STATIONS);

  return [...journeys, ...stations]
    .sort(sortByFrecency)
    .slice(0, MAX_VISITS);
}

function normalizeDefaultJourney(items: SavedRailItem[]): SavedRailItem[] {
  const journeys = items.filter(
    (i): i is SavedJourneyItem => i.kind === "journey",
  );
  if (journeys.length === 0) return items;
  const hasDefault = journeys.some((j) => j.isDefault);
  if (hasDefault) {
    let seen = false;
    return items.map((item) => {
      if (item.kind !== "journey") return item;
      if (item.isDefault && !seen) {
        seen = true;
        return item;
      }
      if (item.isDefault) {
        return { ...item, isDefault: false };
      }
      return item;
    });
  }
  let promoted = false;
  return items.map((item) => {
    if (item.kind === "journey" && !promoted) {
      promoted = true;
      return { ...item, isDefault: true };
    }
    return item;
  });
}

export function rankHomeLines(
  saved: SavedRailItem[],
  visited: VisitedRailEntry[],
  maxLines = 4,
  nowMs = Date.now(),
): HomeLineEntry[] {
  const visitMap = new Map<string, VisitedRailEntry>();
  for (const v of visited) {
    const k = savedItemKey(v.item);
    const prev = visitMap.get(k);
    if (!prev || v.lastVisitedAt > prev.lastVisitedAt) {
      visitMap.set(k, v);
    }
  }

  const out: HomeLineEntry[] = [];
  const seen = new Set<string>();

  const pushEntry = (
    item: SavedRailItem,
    isPinned: boolean,
    isDefault: boolean,
  ) => {
    const key = savedItemKey(item);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      item,
      isPinned,
      isDefault,
      visits: visitMap.get(key)?.visits ?? (isPinned ? 1 : 0),
    });
  };

  // 1. Pinned default journey
  const defaultJourney = saved.find(
    (i): i is SavedJourneyItem => i.kind === "journey" && Boolean(i.isDefault),
  );
  if (defaultJourney) {
    pushEntry(defaultJourney, true, true);
  }

  // 2. Other pinned items in saved order
  for (const item of saved) {
    const isDef = item.kind === "journey" && Boolean(item.isDefault);
    pushEntry(item, true, isDef);
  }

  // 3. Unpinned visits ranked by frecency score then recency
  const unpinned = Array.from(visitMap.values())
    .filter((v) => !seen.has(savedItemKey(v.item)))
    .sort(
      (a, b) =>
        computeFrecencyScore(b, nowMs) - computeFrecencyScore(a, nowMs) ||
        b.lastVisitedAt - a.lastVisitedAt,
    );
  for (const v of unpinned) {
    pushEntry(v.item, false, false);
  }

  return out.slice(0, maxLines);
}

export function rankHomeJourneys(
  saved: SavedRailItem[],
  visited: VisitedRailEntry[],
  maxJourneys = 4,
  nowMs = Date.now(),
): SavedJourneyItem[] {
  const savedJourneys = saved.filter(
    (i): i is SavedJourneyItem => i.kind === "journey",
  );
  const visitedJourneys = visited.filter(
    (v): v is VisitedRailEntry & { item: SavedJourneyItem } =>
      v.item.kind === "journey",
  );
  return rankHomeLines(savedJourneys, visitedJourneys, maxJourneys, nowMs)
    .map((entry) => entry.item)
    .filter((i): i is SavedJourneyItem => i.kind === "journey");
}

export function rankHomeCorridors({
  saved,
  savedTrips,
  visited,
  maxCorridors = 6,
  nowMs = Date.now(),
}: {
  saved: SavedRailItem[];
  savedTrips: ReadonlyArray<
    Pick<SavedTrip, "fromCode" | "fromName" | "toCode" | "toName" | "savedAt">
  >;
  visited: VisitedRailEntry[];
  maxCorridors?: number;
  nowMs?: number;
}): HomeCorridorEntry[] {
  const visitByKey = new Map<string, VisitedRailEntry>();
  for (const v of visited) {
    if (v.item.kind !== "journey") continue;
    const fc = v.item.fromCode.trim().toUpperCase();
    const tc = v.item.toCode.trim().toUpperCase();
    if (!fc || !tc || fc === tc) continue;
    const key = `${fc}:${tc}`;
    const prev = visitByKey.get(key);
    if (!prev || v.lastVisitedAt > prev.lastVisitedAt) {
      visitByKey.set(key, v);
    }
  }

  const tripAggByKey = new Map<
    string,
    {
      fromCode: string;
      fromName: string;
      toCode: string;
      toName: string;
      count: number;
      latestSavedAt: number;
    }
  >();
  for (const t of savedTrips) {
    const fc = t.fromCode.trim().toUpperCase();
    const tc = t.toCode.trim().toUpperCase();
    if (!fc || !tc || fc === tc) continue;
    const key = `${fc}:${tc}`;
    const prev = tripAggByKey.get(key);
    if (!prev) {
      tripAggByKey.set(key, {
        fromCode: fc,
        fromName: t.fromName.trim() || fc,
        toCode: tc,
        toName: t.toName.trim() || tc,
        count: 1,
        latestSavedAt: t.savedAt,
      });
    } else {
      prev.count += 1;
      if (t.savedAt > prev.latestSavedAt) {
        prev.latestSavedAt = t.savedAt;
        if (t.fromName.trim()) prev.fromName = t.fromName.trim();
        if (t.toName.trim()) prev.toName = t.toName.trim();
      }
    }
  }

  const out: HomeCorridorEntry[] = [];
  const seen = new Set<string>();

  const scoreForKey = (key: string): number => {
    const v = visitByKey.get(key);
    return v ? computeFrecencyScore(v, nowMs) : 0;
  };

  // Tier 1: Saved journeys (default first, remaining by frecency then saved order)
  const savedJourneys = saved
    .map((item, idx) => ({ item, idx }))
    .filter(
      (entry): entry is { item: SavedJourneyItem; idx: number } =>
        entry.item.kind === "journey",
    )
    .sort((a, b) => {
      const defDiff = (b.item.isDefault ? 1 : 0) - (a.item.isDefault ? 1 : 0);
      if (defDiff !== 0) return defDiff;
      const keyA = `${a.item.fromCode.trim().toUpperCase()}:${a.item.toCode.trim().toUpperCase()}`;
      const keyB = `${b.item.fromCode.trim().toUpperCase()}:${b.item.toCode.trim().toUpperCase()}`;
      return scoreForKey(keyB) - scoreForKey(keyA) || a.idx - b.idx;
    });

  for (const { item } of savedJourneys) {
    const fc = item.fromCode.trim().toUpperCase();
    const tc = item.toCode.trim().toUpperCase();
    if (!fc || !tc || fc === tc) continue;
    const key = `${fc}:${tc}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const v = visitByKey.get(key);
    const tripAgg = tripAggByKey.get(key);
    out.push({
      key,
      fromCode: fc,
      fromName: item.fromName.trim() || fc,
      toCode: tc,
      toName: item.toName.trim() || tc,
      source: "saved",
      isSaved: true,
      isDefault: Boolean(item.isDefault),
      pinnedServiceCount: tripAgg?.count ?? 0,
      visits: v?.visits ?? 0,
      frecencyScore: v ? computeFrecencyScore(v, nowMs) : 0,
      lastVisitedAt: v?.lastVisitedAt ?? null,
    });
  }

  // Tier 2: Non-saved corridors with pinned exact services
  const pinnedServiceCorridors = Array.from(tripAggByKey.entries())
    .filter(([key]) => !seen.has(key))
    .sort((a, b) => {
      const scoreDiff = scoreForKey(b[0]) - scoreForKey(a[0]);
      if (scoreDiff !== 0) return scoreDiff;
      return b[1].latestSavedAt - a[1].latestSavedAt;
    });

  for (const [key, agg] of pinnedServiceCorridors) {
    seen.add(key);
    const v = visitByKey.get(key);
    out.push({
      key,
      fromCode: agg.fromCode,
      fromName: agg.fromName,
      toCode: agg.toCode,
      toName: agg.toName,
      source: "pinned_service",
      isSaved: false,
      isDefault: false,
      pinnedServiceCount: agg.count,
      visits: v?.visits ?? 0,
      frecencyScore: v ? computeFrecencyScore(v, nowMs) : 0,
      lastVisitedAt: v?.lastVisitedAt ?? null,
    });
  }

  // Tier 3: Non-saved visited journeys ranked by frecency
  const frecencyCorridors = Array.from(visitByKey.entries())
    .filter(([key]) => !seen.has(key))
    .sort((a, b) => {
      const scoreDiff =
        computeFrecencyScore(b[1], nowMs) - computeFrecencyScore(a[1], nowMs);
      if (scoreDiff !== 0) return scoreDiff;
      return b[1].lastVisitedAt - a[1].lastVisitedAt;
    });

  for (const [key, v] of frecencyCorridors) {
    if (v.item.kind !== "journey") continue;
    seen.add(key);
    const fc = v.item.fromCode.trim().toUpperCase();
    const tc = v.item.toCode.trim().toUpperCase();
    out.push({
      key,
      fromCode: fc,
      fromName: v.item.fromName.trim() || fc,
      toCode: tc,
      toName: v.item.toName.trim() || tc,
      source: "frecency",
      isSaved: false,
      isDefault: false,
      pinnedServiceCount: 0,
      visits: v.visits,
      frecencyScore: computeFrecencyScore(v, nowMs),
      lastVisitedAt: v.lastVisitedAt,
    });
  }

  return out.slice(0, maxCorridors);
}

export function serializeFrecencyCookie(
  saved: SavedRailItem[],
  visited: VisitedRailEntry[],
  nowMs = Date.now(),
): string {
  const visitByKey = new Map<string, VisitedRailEntry>();
  for (const v of visited) {
    if (v.item.kind !== "journey") continue;
    const fc = v.item.fromCode.trim().toUpperCase();
    const tc = v.item.toCode.trim().toUpperCase();
    if (!fc || !tc || fc === tc) continue;
    const key = `${fc}:${tc}`;
    const prev = visitByKey.get(key);
    if (!prev || v.lastVisitedAt > prev.lastVisitedAt) {
      visitByKey.set(key, v);
    }
  }

  const seen = new Set<string>();
  const parts: string[] = [];

  const pushEntry = (
    fromCode: string,
    toCode: string,
    flags: 0 | 1 | 2,
    v: VisitedRailEntry | undefined,
  ) => {
    const fc = fromCode.trim().toUpperCase();
    const tc = toCode.trim().toUpperCase();
    if (!fc || !tc || fc === tc) return;
    const key = `${fc}:${tc}`;
    if (seen.has(key)) return;
    if (parts.length >= MAX_FRECENCY_COOKIE_ENTRIES) return;
    seen.add(key);
    const visits = v ? Math.max(1, Math.floor(v.visits)) : 0;
    const score = v ? computeDecayedBaseScore(v, nowMs) : 0;
    const lastSec = v ? Math.max(0, Math.floor(v.lastVisitedAt / 1000)) : 0;
    const slots = v?.slotCounts ? v.slotCounts.join("-") : "0-0-0-0";
    parts.push(`${fc}:${tc}|${flags}|${visits}|${score.toFixed(2)}|${lastSec}|${slots}`);
  };

  for (const item of saved) {
    if (item.kind !== "journey") continue;
    const key = `${item.fromCode.trim().toUpperCase()}:${item.toCode.trim().toUpperCase()}`;
    pushEntry(
      item.fromCode,
      item.toCode,
      item.isDefault ? 2 : 1,
      visitByKey.get(key),
    );
  }

  const rankedVisits = Array.from(visitByKey.entries())
    .filter(([key]) => !seen.has(key))
    .sort(
      (a, b) =>
        computeFrecencyScore(b[1], nowMs) - computeFrecencyScore(a[1], nowMs) ||
        b[1].lastVisitedAt - a[1].lastVisitedAt,
    );

  for (const [, v] of rankedVisits) {
    if (v.item.kind !== "journey") continue;
    pushEntry(v.item.fromCode, v.item.toCode, 0, v);
  }

  return parts.join(",");
}

export function parseFrecencyCookie(
  raw: string | undefined | null,
): FrecencyCookieEntry[] {
  if (!raw) return [];
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const seen = new Set<string>();
  const out: FrecencyCookieEntry[] = [];
  for (const chunk of decoded.split(",")) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const parts = trimmed.split("|");
    if (parts.length !== 6) continue;
    const [pairRaw, flagsRaw, visitsRaw, scoreRaw, lastSecRaw, slotsRaw] = parts;
    const pair = pairRaw?.split(":");
    if (!pair || pair.length !== 2) continue;
    const fromCode = pair[0]?.trim().toUpperCase();
    const toCode = pair[1]?.trim().toUpperCase();
    if (!fromCode || !toCode || fromCode === toCode) continue;
    const key = `${fromCode}:${toCode}`;
    if (seen.has(key)) continue;

    const flagsNum = Number.parseInt(flagsRaw ?? "", 10);
    if (flagsNum !== 0 && flagsNum !== 1 && flagsNum !== 2) continue;
    const visits = Number.parseInt(visitsRaw ?? "", 10);
    const score = Number.parseFloat(scoreRaw ?? "");
    const lastSec = Number.parseInt(lastSecRaw ?? "", 10);
    if (
      !Number.isFinite(visits) ||
      visits < 0 ||
      !Number.isFinite(score) ||
      score < 0 ||
      !Number.isFinite(lastSec) ||
      lastSec < 0
    ) {
      continue;
    }

    let slotCounts: TimeSlotCounts | undefined;
    if (slotsRaw) {
      const sp = slotsRaw.split("-").map((s) => Number.parseInt(s, 10));
      if (
        sp.length === 4 &&
        sp.every((n) => Number.isFinite(n) && n >= 0) &&
        sp[0] + sp[1] + sp[2] + sp[3] > 0
      ) {
        slotCounts = [sp[0], sp[1], sp[2], sp[3]];
      }
    }

    seen.add(key);
    out.push({
      fromCode,
      toCode,
      flags: flagsNum,
      visits,
      score,
      lastVisitedAt: lastSec * 1000,
      ...(slotCounts ? { slotCounts } : {}),
    });
    if (out.length >= MAX_FRECENCY_COOKIE_ENTRIES) break;
  }
  return out;
}

const STATION_CODE_RE = /^[A-Z0-9_-]{1,16}$/i;

export function normalizeCorridorKey(
  raw: string | undefined | null,
): string | null {
  if (!raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const trimmed = decoded.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(":");
  if (parts.length !== 2) return null;
  const fromCode = parts[0]?.trim() ?? "";
  const toCode = parts[1]?.trim() ?? "";
  if (
    !STATION_CODE_RE.test(fromCode) ||
    !STATION_CODE_RE.test(toCode) ||
    fromCode.toUpperCase() === toCode.toUpperCase()
  ) {
    return null;
  }
  return `${fromCode.toUpperCase()}:${toCode.toUpperCase()}`;
}

export type UkTimeSlot = 0 | 1 | 2 | 3;

export interface SelectedCorridorPref {
  key: string;
  reversed: boolean;
}

export type SelectedCorridorSlotMap = Partial<
  Record<UkTimeSlot, SelectedCorridorPref>
>;

export function parseSelectedCorridorCookie(
  raw: string | undefined | null,
): string | null {
  return normalizeCorridorKey(raw);
}

export function parseSelectedCorridorSlots(
  raw: string | undefined | null,
): SelectedCorridorSlotMap {
  if (!raw) return {};
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const out: SelectedCorridorSlotMap = {};
  for (const chunk of decoded.split(",")) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const slotNum = Number.parseInt(trimmed.slice(0, eqIdx).trim(), 10);
    if (slotNum !== 0 && slotNum !== 1 && slotNum !== 2 && slotNum !== 3) {
      continue;
    }
    const val = trimmed.slice(eqIdx + 1).trim();
    const parts = val.split(":");
    if (parts.length !== 2 && parts.length !== 3) continue;
    const reversed = parts.length === 3 && parts[2].trim().toLowerCase() === "r";
    if (parts.length === 3 && !reversed) continue;
    const key = normalizeCorridorKey(`${parts[0]}:${parts[1]}`);
    if (!key) continue;
    out[slotNum as UkTimeSlot] = { key, reversed };
  }
  return out;
}

export function serializeSelectedCorridorSlots(
  slots: SelectedCorridorSlotMap,
): string {
  const parts: string[] = [];
  for (const slot of [0, 1, 2, 3] as const) {
    const entry = slots[slot];
    if (!entry) continue;
    const norm = normalizeCorridorKey(entry.key);
    if (!norm) continue;
    parts.push(`${slot}=${norm}${entry.reversed ? ":r" : ""}`);
  }
  return parts.join(",");
}

export function resolveSelectedCorridorPrefForSlot(
  slots: SelectedCorridorSlotMap,
  legacyKey: string | null | undefined,
  nowMs = Date.now(),
): SelectedCorridorPref | null {
  const hasAnySlot =
    slots[0] !== undefined ||
    slots[1] !== undefined ||
    slots[2] !== undefined ||
    slots[3] !== undefined;
  if (hasAnySlot) {
    const slot = getUkTimeSlot(nowMs);
    return slots[slot] ?? null;
  }
  const norm = normalizeCorridorKey(legacyKey);
  return norm ? { key: norm, reversed: false } : null;
}

export function resolveSelectedHomeCorridor<T extends { key: string }>(
  corridors: ReadonlyArray<T>,
  selectedKey: string | null | undefined,
): T | null {
  if (corridors.length === 0) return null;
  const norm = normalizeCorridorKey(selectedKey);
  if (norm) {
    const match = corridors.find((c) => c.key.toUpperCase() === norm);
    if (match) return match;
  }
  return corridors[0];
}

function readCookieValue(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const raw = trimmed.slice(prefix.length);
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

let memorySelectedCorridorKey: string | null | undefined = undefined;
let memorySelectedCorridorSlots: SelectedCorridorSlotMap | undefined =
  undefined;

export function readSelectedHomeCorridor(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SELECTED_CORRIDOR_STORAGE_KEY);
    if (raw !== null) {
      return normalizeCorridorKey(raw);
    }
  } catch {
    // Fall through to in-memory / cookie fallback
  }
  if (memorySelectedCorridorKey !== undefined) {
    return memorySelectedCorridorKey;
  }
  return parseSelectedCorridorCookie(
    readCookieValue(SELECTED_CORRIDOR_COOKIE_NAME),
  );
}

export function readSelectedHomeCorridorSlots(): SelectedCorridorSlotMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(SELECTED_CORRIDOR_SLOTS_STORAGE_KEY);
    if (raw !== null) {
      return parseSelectedCorridorSlots(raw);
    }
  } catch {
    // Fall through to in-memory / cookie fallback
  }
  if (memorySelectedCorridorSlots !== undefined) {
    return memorySelectedCorridorSlots;
  }
  return parseSelectedCorridorSlots(
    readCookieValue(SELECTED_CORRIDOR_SLOTS_COOKIE_NAME),
  );
}

export function syncSelectedCorridorCookie(keyOverride?: string | null): void {
  if (typeof document === "undefined") return;
  try {
    const norm =
      keyOverride !== undefined
        ? normalizeCorridorKey(keyOverride)
        : readSelectedHomeCorridor();
    if (norm) {
      document.cookie = `${SELECTED_CORRIDOR_COOKIE_NAME}=${encodeURIComponent(norm)}; path=/; max-age=31536000; SameSite=Lax`;
    } else {
      document.cookie = `${SELECTED_CORRIDOR_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
    }
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

export function syncSelectedCorridorSlotsCookie(
  slotsOverride?: SelectedCorridorSlotMap,
): void {
  if (typeof document === "undefined") return;
  try {
    const slots = slotsOverride ?? readSelectedHomeCorridorSlots();
    const serialized = serializeSelectedCorridorSlots(slots);
    if (serialized) {
      document.cookie = `${SELECTED_CORRIDOR_SLOTS_COOKIE_NAME}=${encodeURIComponent(serialized)}; path=/; max-age=31536000; SameSite=Lax`;
    } else {
      document.cookie = `${SELECTED_CORRIDOR_SLOTS_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
    }
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

function persistSelectedHomeCorridorValue(key: string | null): string | null {
  const norm = normalizeCorridorKey(key);
  memorySelectedCorridorKey = norm;
  if (typeof window !== "undefined") {
    try {
      if (norm) {
        window.localStorage.setItem(SELECTED_CORRIDOR_STORAGE_KEY, norm);
      } else {
        window.localStorage.removeItem(SELECTED_CORRIDOR_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
  syncSelectedCorridorCookie(norm);
  return norm;
}

function persistSelectedHomeCorridorSlotsValue(
  slots: SelectedCorridorSlotMap,
): SelectedCorridorSlotMap {
  const serialized = serializeSelectedCorridorSlots(slots);
  const normalized = parseSelectedCorridorSlots(serialized);
  memorySelectedCorridorSlots = normalized;
  if (typeof window !== "undefined") {
    try {
      if (serialized) {
        window.localStorage.setItem(
          SELECTED_CORRIDOR_SLOTS_STORAGE_KEY,
          serialized,
        );
      } else {
        window.localStorage.removeItem(SELECTED_CORRIDOR_SLOTS_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
  syncSelectedCorridorSlotsCookie(normalized);
  return normalized;
}

export function writeSelectedHomeCorridor(key: string | null): void {
  if (typeof window === "undefined") return;
  persistSelectedHomeCorridorValue(key);
  if (key === null) {
    persistSelectedHomeCorridorSlotsValue({});
  }
  window.dispatchEvent(new Event(SAVED_CHANGE_EVENT));
}

export function writeSelectedHomeCorridorForSlot(
  key: string | null,
  options?: { reversed?: boolean; nowMs?: number },
): void {
  if (typeof window === "undefined") return;
  const slot = getUkTimeSlot(options?.nowMs ?? Date.now());
  const current = { ...readSelectedHomeCorridorSlots() };
  const norm = normalizeCorridorKey(key);
  if (norm) {
    current[slot] = { key: norm, reversed: Boolean(options?.reversed) };
  } else {
    delete current[slot];
  }
  persistSelectedHomeCorridorSlotsValue(current);
  // Clear legacy global key so slot-based selection governs without cross-slot bleed
  persistSelectedHomeCorridorValue(null);
  window.dispatchEvent(new Event(SAVED_CHANGE_EVENT));
}

function clearSelectedCorridorIfMissing(
  candidateKey: string,
  saved: SavedRailItem[],
  visited: VisitedRailEntry[],
  trips: SavedTrip[],
): void {
  const norm = normalizeCorridorKey(candidateKey);
  if (!norm) return;
  const currentLegacy = readSelectedHomeCorridor();
  const currentSlots = readSelectedHomeCorridorSlots();
  const matchesSlot = ([0, 1, 2, 3] as const).some(
    (s) => currentSlots[s]?.key === norm,
  );
  if (currentLegacy !== norm && !matchesSlot) return;

  const stillPresent = rankHomeCorridors({
    saved,
    savedTrips: trips,
    visited,
    maxCorridors: 6,
  }).some((c) => c.key === norm);
  if (!stillPresent) {
    if (currentLegacy === norm) {
      persistSelectedHomeCorridorValue(null);
    }
    if (matchesSlot) {
      const nextSlots: SelectedCorridorSlotMap = {};
      for (const s of [0, 1, 2, 3] as const) {
        if (currentSlots[s] && currentSlots[s]!.key !== norm) {
          nextSlots[s] = currentSlots[s];
        }
      }
      persistSelectedHomeCorridorSlotsValue(nextSlots);
    }
  }
}

export function syncHomeCookies(
  savedOverride?: SavedRailItem[],
  visitedOverride?: VisitedRailEntry[],
  tripsOverride?: SavedTrip[],
): void {
  if (typeof document === "undefined") return;
  try {
    syncSelectedCorridorCookie();
    syncSelectedCorridorSlotsCookie();

    const saved = savedOverride ?? readSavedRailItems();
    const visited = visitedOverride ?? readVisitedRailItems();
    const savedTrips = tripsOverride ?? readSavedTrips();
    const nowMs = Date.now();

    const frecencyVal = serializeFrecencyCookie(saved, visited, nowMs);
    if (frecencyVal) {
      document.cookie = `${FRECENCY_COOKIE_NAME}=${encodeURIComponent(frecencyVal)}; path=/; max-age=31536000; SameSite=Lax`;
    } else {
      document.cookie = `${FRECENCY_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
    }

    const topCorridor = rankHomeCorridors({
      saved,
      savedTrips,
      visited,
      maxCorridors: 1,
      nowMs,
    })[0];
    if (topCorridor) {
      const rawVal = `j:${topCorridor.fromCode}:${topCorridor.toCode}`;
      document.cookie = `${COMMUTE_COOKIE_NAME}=${encodeURIComponent(rawVal)}; path=/; max-age=31536000; SameSite=Lax`;
      return;
    }

    const topLine = rankHomeLines(saved, visited, 1, nowMs)[0]?.item ?? null;
    if (topLine) {
      const rawVal =
        topLine.kind === "journey"
          ? `j:${topLine.fromCode.toUpperCase()}:${topLine.toCode.toUpperCase()}`
          : `s:${topLine.code.toUpperCase()}`;
      document.cookie = `${COMMUTE_COOKIE_NAME}=${encodeURIComponent(rawVal)}; path=/; max-age=31536000; SameSite=Lax`;
    } else {
      document.cookie = `${COMMUTE_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
    }
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

export function parseHomeCommuteCookie(
  raw: string | undefined | null,
): HomeCommuteCookie | null {
  if (!raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const trimmed = decoded.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("s:")) {
    const code = trimmed.slice(2).trim().toUpperCase();
    return code ? { kind: "station", code } : null;
  }

  const body = trimmed.startsWith("j:") ? trimmed.slice(2) : trimmed;
  const parts = body.split(":");
  if (parts.length !== 2) return null;
  const fromCode = parts[0]?.trim().toUpperCase();
  const toCode = parts[1]?.trim().toUpperCase();
  if (!fromCode || !toCode || fromCode === toCode) return null;
  return { kind: "corridor", fromCode, toCode };
}

export function parseCommuteCookie(
  raw: string | undefined | null,
): { fromCode: string; toCode: string } | null {
  const parsed = parseHomeCommuteCookie(raw);
  if (!parsed || parsed.kind !== "corridor") return null;
  return { fromCode: parsed.fromCode, toCode: parsed.toCode };
}

export function readVisitedRailItems(): VisitedRailEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(VISITS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidVisitedEntry).map(normalizeVisitedEntry);
  } catch {
    return [];
  }
}

function writeVisitedRailItems(
  entries: VisitedRailEntry[],
  savedOverride?: SavedRailItem[],
): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = entries.slice(0, MAX_VISITS);
    window.localStorage.setItem(VISITS_STORAGE_KEY, JSON.stringify(trimmed));
    syncHomeCookies(savedOverride ?? readSavedRailItems(), trimmed);
    window.dispatchEvent(new Event(SAVED_CHANGE_EVENT));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function readSavedRailItems(): SavedRailItem[] {
  if (typeof window === "undefined") return [];
  try {
    const rawV2 = window.localStorage.getItem(STORAGE_KEY_V2);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (Array.isArray(parsed)) {
        return normalizeDefaultJourney(parsed.filter(isValidItem));
      }
    }
    const rawV1 = window.localStorage.getItem(STORAGE_KEY_V1);
    if (rawV1) {
      const parsed = JSON.parse(rawV1);
      if (Array.isArray(parsed)) {
        const migrated = normalizeDefaultJourney(parsed.filter(isValidItem));
        window.localStorage.setItem(
          STORAGE_KEY_V2,
          JSON.stringify(migrated.slice(0, MAX_ITEMS)),
        );
        syncHomeCookies(migrated, readVisitedRailItems());
        return migrated;
      }
    }
    return [];
  } catch {
    return [];
  }
}

function writeSavedRailItems(items: SavedRailItem[]): void {
  if (typeof window === "undefined") return;
  try {
    const normalized = normalizeDefaultJourney(items).slice(0, MAX_ITEMS);
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(normalized));
    syncHomeCookies(normalized, readVisitedRailItems());
    window.dispatchEvent(new Event(SAVED_CHANGE_EVENT));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function getHomeLines(maxLines = 4): HomeLineEntry[] {
  return rankHomeLines(readSavedRailItems(), readVisitedRailItems(), maxLines);
}

export function recordRailVisit(item: SavedRailItem, nowMs = Date.now()): void {
  if (typeof window === "undefined") return;
  const combined = applyRailVisit(readVisitedRailItems(), item, nowMs);
  writeVisitedRailItems(combined);
}

export function removeVisitedRailItem(target: SavedRailItem): void {
  const key = savedItemKey(target);
  const nextSaved = normalizeDefaultJourney(
    readSavedRailItems().filter((item) => savedItemKey(item) !== key),
  ).slice(0, MAX_ITEMS);
  const nextVisits = readVisitedRailItems().filter(
    (v) => savedItemKey(v.item) !== key,
  );
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(nextSaved));
  } catch {
    // Ignore storage errors
  }
  if (target.kind === "journey") {
    clearSelectedCorridorIfMissing(
      `${target.fromCode}:${target.toCode}`,
      nextSaved,
      nextVisits,
      readSavedTrips(),
    );
  }
  writeVisitedRailItems(nextVisits, nextSaved);
}

export function getDefaultJourney(): SavedJourneyItem | null {
  const items = readSavedRailItems();
  return (
    items.find(
      (i): i is SavedJourneyItem => i.kind === "journey" && Boolean(i.isDefault),
    ) ??
    items.find((i): i is SavedJourneyItem => i.kind === "journey") ??
    null
  );
}

export function getSavedJourneys(): SavedJourneyItem[] {
  return readSavedRailItems().filter(
    (i): i is SavedJourneyItem => i.kind === "journey",
  );
}

export function isRailItemSaved(target: SavedRailItem): boolean {
  const key = savedItemKey(target);
  return readSavedRailItems().some((item) => savedItemKey(item) === key);
}

export function toggleSavedRailItem(target: SavedRailItem): boolean {
  const current = readSavedRailItems();
  const key = savedItemKey(target);
  const exists = current.some((item) => savedItemKey(item) === key);
  if (exists) {
    const nextSaved = normalizeDefaultJourney(
      current.filter((item) => savedItemKey(item) !== key),
    ).slice(0, MAX_ITEMS);
    if (target.kind === "journey") {
      clearSelectedCorridorIfMissing(
        `${target.fromCode}:${target.toCode}`,
        nextSaved,
        readVisitedRailItems(),
        readSavedTrips(),
      );
    }
    writeSavedRailItems(nextSaved);
    return false;
  }
  const hasJourney = current.some((i) => i.kind === "journey");
  const enriched: SavedRailItem =
    target.kind === "journey"
      ? { ...target, isDefault: target.isDefault ?? !hasJourney }
      : target;
  const next = [enriched, ...current.filter((item) => savedItemKey(item) !== key)].slice(
    0,
    MAX_ITEMS,
  );
  writeSavedRailItems(next);
  return true;
}

export function saveAndSetDefaultJourney(journey: Omit<SavedJourneyItem, "kind">): void {
  const current = readSavedRailItems();
  const target: SavedJourneyItem = { ...journey, kind: "journey", isDefault: true };
  const key = savedItemKey(target);
  const others = current
    .filter((item) => savedItemKey(item) !== key)
    .map((item) =>
      item.kind === "journey" ? { ...item, isDefault: false } : item,
    );
  const pairKey = `${journey.fromCode}:${journey.toCode}`;
  persistSelectedHomeCorridorValue(pairKey);
  const existingSlots = readSelectedHomeCorridorSlots();
  if (Object.keys(existingSlots).length > 0) {
    const norm = normalizeCorridorKey(pairKey);
    if (norm) {
      persistSelectedHomeCorridorSlotsValue({
        ...existingSlots,
        [getUkTimeSlot()]: { key: norm, reversed: false },
      });
    }
  }
  writeSavedRailItems([target, ...others]);
}

export function setDefaultJourneyByKey(fromCode: string, toCode: string): void {
  const targetKey = `j:${fromCode.toUpperCase()}:${toCode.toUpperCase()}`;
  const current = readSavedRailItems();
  const next = current.map((item) => {
    if (item.kind !== "journey") return item;
    return { ...item, isDefault: savedItemKey(item) === targetKey };
  });
  writeSavedRailItems(next);
}

export function removeSavedRailItem(target: SavedRailItem): void {
  const key = savedItemKey(target);
  const nextSaved = normalizeDefaultJourney(
    readSavedRailItems().filter((item) => savedItemKey(item) !== key),
  ).slice(0, MAX_ITEMS);
  if (target.kind === "journey") {
    clearSelectedCorridorIfMissing(
      `${target.fromCode}:${target.toCode}`,
      nextSaved,
      readVisitedRailItems(),
      readSavedTrips(),
    );
  }
  writeSavedRailItems(nextSaved);
}

export function savedTripKey(params: {
  fromCode: string;
  toCode: string;
  depTimeHm: string;
  uid?: string | null;
}): string {
  const from = params.fromCode.trim().toUpperCase();
  const to = params.toCode.trim().toUpperCase();
  const hm = params.depTimeHm.trim();
  const uid = (params.uid ?? "").trim().toUpperCase();
  return uid ? `t:${from}:${to}:${hm}:${uid}` : `t:${from}:${to}:${hm}`;
}

function isValidSavedTrip(x: unknown): x is SavedTrip {
  if (typeof x !== "object" || x === null) return false;
  const obj = x as Record<string, unknown>;
  return (
    typeof obj.uid === "string" &&
    typeof obj.depTimeHm === "string" &&
    /^\d{2}:\d{2}$/.test(obj.depTimeHm) &&
    typeof obj.fromCode === "string" &&
    obj.fromCode.trim().length > 0 &&
    typeof obj.fromName === "string" &&
    typeof obj.toCode === "string" &&
    obj.toCode.trim().length > 0 &&
    typeof obj.toName === "string" &&
    typeof obj.savedAt === "number" &&
    Number.isFinite(obj.savedAt)
  );
}

export function serializeTripsCookie(
  trips: ReadonlyArray<Pick<SavedTrip, "uid" | "fromCode" | "toCode" | "depTimeHm">>,
): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const t of trips) {
    const uid = t.uid.trim();
    const from = t.fromCode.trim().toUpperCase();
    const to = t.toCode.trim().toUpperCase();
    const hm = t.depTimeHm.trim();
    if (!uid || !from || !to || from === to || !/^\d{2}:\d{2}$/.test(hm)) continue;
    const key = savedTripKey({ fromCode: from, toCode: to, depTimeHm: hm, uid });
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(`${uid}|${from}|${to}|${hm}`);
    if (parts.length >= MAX_COOKIE_TRIPS) break;
  }
  return parts.join(",");
}

export function parseTripsCookie(
  raw: string | undefined | null,
): SavedTripSpec[] {
  if (!raw) return [];
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const seen = new Set<string>();
  const out: SavedTripSpec[] = [];
  for (const chunk of decoded.split(",")) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const parts = trimmed.split("|");
    if (parts.length !== 4) continue;
    const [uidRaw, fromRaw, toRaw, hmRaw] = parts;
    const uid = uidRaw?.trim();
    const fromCode = fromRaw?.trim().toUpperCase();
    const toCode = toRaw?.trim().toUpperCase();
    const depTimeHm = hmRaw?.trim();
    if (
      !uid ||
      !fromCode ||
      !toCode ||
      fromCode === toCode ||
      !/^\d{2}:\d{2}$/.test(depTimeHm ?? "")
    ) {
      continue;
    }
    const key = savedTripKey({ fromCode, toCode, depTimeHm, uid });
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ uid, fromCode, toCode, depTimeHm });
    if (out.length >= MAX_COOKIE_TRIPS) break;
  }
  return out;
}

function syncTripsCookie(trips: SavedTrip[]): void {
  if (typeof document === "undefined") return;
  try {
    const val = serializeTripsCookie(trips);
    if (val) {
      document.cookie = `${TRIPS_COOKIE_NAME}=${encodeURIComponent(val)}; path=/; max-age=31536000; SameSite=Lax`;
    } else {
      document.cookie = `${TRIPS_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
    }
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

export function readSavedTrips(): SavedTrip[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(TRIPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: SavedTrip[] = [];
    for (const item of parsed) {
      if (!isValidSavedTrip(item)) continue;
      const key = savedTripKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...item, id: key });
    }
    return out.slice(0, MAX_TRIPS);
  } catch {
    return [];
  }
}

function writeSavedTrips(trips: SavedTrip[]): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = trips.slice(0, MAX_TRIPS);
    window.localStorage.setItem(TRIPS_STORAGE_KEY, JSON.stringify(trimmed));
    syncTripsCookie(trimmed);
    syncHomeCookies(undefined, undefined, trimmed);
    window.dispatchEvent(new Event(SAVED_CHANGE_EVENT));
  } catch {
    // Ignore storage errors
  }
}

export function filterTripsForCorridor<
  T extends { fromCode: string; toCode: string },
>(trips: ReadonlyArray<T>, fromCode: string, toCode: string): T[] {
  const fc = fromCode.trim().toUpperCase();
  const tc = toCode.trim().toUpperCase();
  if (!fc || !tc) return [];
  return trips.filter(
    (t) =>
      t.fromCode.trim().toUpperCase() === fc &&
      t.toCode.trim().toUpperCase() === tc,
  );
}

function matchesTripTarget(
  candidate: SavedTrip,
  params: {
    fromCode: string;
    toCode: string;
    depTimeHm: string;
    uid?: string | null;
    tripKey?: string | null;
  },
): boolean {
  const candidateKey = savedTripKey(candidate);
  if (candidateKey === savedTripKey(params)) return true;
  if (params.tripKey && candidateKey === params.tripKey) return true;
  return false;
}

export function isTripSaved(params: {
  fromCode: string;
  toCode: string;
  depTimeHm: string;
  uid?: string | null;
  tripKey?: string | null;
}): boolean {
  return readSavedTrips().some((t) => matchesTripTarget(t, params));
}

export function saveTrip(
  trip: Omit<SavedTrip, "id" | "savedAt"> & { savedAt?: number },
): SavedTrip[] {
  const key = savedTripKey(trip);
  const entry: SavedTrip = {
    ...trip,
    id: key,
    fromCode: trip.fromCode.trim().toUpperCase(),
    toCode: trip.toCode.trim().toUpperCase(),
    depTimeHm: trip.depTimeHm.trim(),
    uid: trip.uid.trim(),
    savedAt: trip.savedAt ?? Date.now(),
  };
  const rest = readSavedTrips().filter((t) => savedTripKey(t) !== key);
  const next = [entry, ...rest].slice(0, MAX_TRIPS);
  writeSavedTrips(next);
  return next;
}

export function removeSavedTrip(params: {
  fromCode: string;
  toCode: string;
  depTimeHm: string;
  uid?: string | null;
  tripKey?: string | null;
}): SavedTrip[] {
  const next = readSavedTrips().filter((t) => !matchesTripTarget(t, params));
  writeSavedTrips(next);
  return next;
}

export function toggleSavedTrip(
  trip: Omit<SavedTrip, "id" | "savedAt"> & { tripKey?: string | null },
): boolean {
  const { tripKey, ...rest } = trip;
  const target = { ...rest, tripKey };
  const exists = isTripSaved(target);
  if (exists) {
    removeSavedTrip(target);
    return false;
  }
  saveTrip(rest);
  return true;
}

export interface SavedStateSnapshot {
  mounted: boolean;
  trips: SavedTrip[];
  saved: SavedRailItem[];
  visited: VisitedRailEntry[];
  selectedCorridorKey: string | null;
  selectedCorridorSlots: SelectedCorridorSlotMap;
}

const EMPTY_CORRIDOR_SLOTS: SelectedCorridorSlotMap = Object.freeze({});

const SERVER_SAVED_STATE_SNAPSHOT: SavedStateSnapshot = Object.freeze({
  mounted: false,
  trips: [],
  saved: [],
  visited: [],
  selectedCorridorKey: null,
  selectedCorridorSlots: EMPTY_CORRIDOR_SLOTS,
});

let cachedStateRaw = "";
let cachedStateSnapshot: SavedStateSnapshot = SERVER_SAVED_STATE_SNAPSHOT;

export function subscribeSavedStore(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(SAVED_CHANGE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(SAVED_CHANGE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function getClientSavedStateSnapshot(): SavedStateSnapshot {
  if (typeof window === "undefined") return SERVER_SAVED_STATE_SNAPSHOT;
  let tripsRaw = "";
  let savedV2Raw = "";
  let savedV1Raw = "";
  let visitedRaw = "";
  let selectedRaw = "";
  let selectedSlotsRaw = "";
  let storageFailed = false;
  try {
    tripsRaw = window.localStorage.getItem(TRIPS_STORAGE_KEY) ?? "";
    savedV2Raw = window.localStorage.getItem(STORAGE_KEY_V2) ?? "";
    savedV1Raw = window.localStorage.getItem(STORAGE_KEY_V1) ?? "";
    visitedRaw = window.localStorage.getItem(VISITS_STORAGE_KEY) ?? "";
    selectedRaw =
      window.localStorage.getItem(SELECTED_CORRIDOR_STORAGE_KEY) ?? "";
    selectedSlotsRaw =
      window.localStorage.getItem(SELECTED_CORRIDOR_SLOTS_STORAGE_KEY) ?? "";
  } catch {
    storageFailed = true;
  }
  const selectedCorridorKey = readSelectedHomeCorridor();
  const selectedCorridorSlots = readSelectedHomeCorridorSlots();
  const normalizedSlotsRaw = serializeSelectedCorridorSlots(selectedCorridorSlots);
  const combinedRaw = storageFailed
    ? `__err__\0${selectedCorridorKey ?? ""}\0${normalizedSlotsRaw}`
    : `${tripsRaw}\0${savedV2Raw}\0${savedV1Raw}\0${visitedRaw}\0${selectedRaw}\0${selectedSlotsRaw}\0${selectedCorridorKey ?? ""}\0${normalizedSlotsRaw}`;
  if (combinedRaw !== cachedStateRaw || !cachedStateSnapshot.mounted) {
    cachedStateRaw = combinedRaw;
    cachedStateSnapshot = storageFailed
      ? {
          mounted: true,
          trips: cachedStateSnapshot.trips,
          saved: cachedStateSnapshot.saved,
          visited: cachedStateSnapshot.visited,
          selectedCorridorKey,
          selectedCorridorSlots,
        }
      : {
          mounted: true,
          trips: readSavedTrips(),
          saved: readSavedRailItems(),
          visited: readVisitedRailItems(),
          selectedCorridorKey,
          selectedCorridorSlots,
        };
  }
  return cachedStateSnapshot;
}

export interface PinServiceTooltipContent {
  action: "Pin" | "Unpin";
  depTimeHm: string;
  operatorShortName: string | null;
  continuingToName: string | null;
  targetPrefix: "To" | "Pinned to";
  routeLabel: string;
  targetSuffix: "route and Home";
  headline: string;
  subline: string;
}

export function formatPinServiceTooltip(
  trip: Pick<
    SavedTrip,
    "depTimeHm" | "fromName" | "toName" | "operatorShortName" | "trainDestName"
  >,
  pinned: boolean,
): PinServiceTooltipContent {
  const depTimeHm = trip.depTimeHm.trim();
  const rawOperator = trip.operatorShortName?.trim() ?? "";
  const operatorShortName =
    rawOperator && rawOperator.toUpperCase() !== "UNK" ? rawOperator : null;
  const toName = trip.toName.trim();
  const rawDest = trip.trainDestName?.trim() ?? "";
  const continuingToName =
    rawDest && rawDest.toLowerCase() !== toName.toLowerCase() ? rawDest : null;
  const routeLabel = `${trip.fromName.trim()} → ${toName}`;
  const action = pinned ? "Unpin" : "Pin";
  const targetPrefix = pinned ? "Pinned to" : "To";
  const targetSuffix = "route and Home" as const;
  const headline = `${action} ${depTimeHm}${operatorShortName ? ` ${operatorShortName}` : ""} service${continuingToName ? ` (to ${continuingToName})` : ""}`;
  const subline = `${targetPrefix} ${routeLabel} ${targetSuffix}`;

  return {
    action,
    depTimeHm,
    operatorShortName,
    continuingToName,
    targetPrefix,
    routeLabel,
    targetSuffix,
    headline,
    subline,
  };
}

export function getServerSavedStateSnapshot(): SavedStateSnapshot {
  return SERVER_SAVED_STATE_SNAPSHOT;
}
