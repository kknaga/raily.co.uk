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

export type SavedJourneyItem = Extract<SavedRailItem, { kind: "journey" }>;

export interface VisitedRailEntry {
  item: SavedRailItem;
  visits: number;
  lastVisitedAt: number;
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
const MAX_ITEMS = 8;
const MAX_VISITS = 12;
export const COMMUTE_COOKIE_NAME = "raily_commute";
export const SAVED_CHANGE_EVENT = "raily:saved-change";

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

  // 3. Frequent unpinned visits (>= 3 visits, most visited first then recency)
  const unpinned = Array.from(visitMap.values()).filter(
    (v) => !seen.has(savedItemKey(v.item)),
  );
  const frequent = unpinned
    .filter((v) => v.visits >= 3)
    .sort(
      (a, b) =>
        b.visits - a.visits || b.lastVisitedAt - a.lastVisitedAt,
    );
  for (const v of frequent) {
    pushEntry(v.item, false, false);
  }

  // 4. Recent unpinned visits (1+ visits, most recent first)
  const recent = unpinned
    .filter((v) => !seen.has(savedItemKey(v.item)))
    .sort((a, b) => b.lastVisitedAt - a.lastVisitedAt);
  for (const v of recent) {
    pushEntry(v.item, false, false);
  }

  return out.slice(0, maxLines);
}

function syncCommuteCookieFromStores(
  saved: SavedRailItem[],
  visited: VisitedRailEntry[],
): void {
  if (typeof document === "undefined") return;
  try {
    const top = rankHomeLines(saved, visited, 1)[0]?.item ?? null;
    if (top) {
      const rawVal =
        top.kind === "journey"
          ? `j:${top.fromCode.toUpperCase()}:${top.toCode.toUpperCase()}`
          : `s:${top.code.toUpperCase()}`;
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
    return parsed.filter(isValidVisitedEntry);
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
    syncCommuteCookieFromStores(savedOverride ?? readSavedRailItems(), trimmed);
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
        syncCommuteCookieFromStores(migrated, readVisitedRailItems());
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
    syncCommuteCookieFromStores(normalized, readVisitedRailItems());
    window.dispatchEvent(new Event(SAVED_CHANGE_EVENT));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function getHomeLines(maxLines = 4): HomeLineEntry[] {
  return rankHomeLines(readSavedRailItems(), readVisitedRailItems(), maxLines);
}

export function recordRailVisit(item: SavedRailItem): void {
  if (typeof window === "undefined") return;
  const key = savedItemKey(item);
  const current = readVisitedRailItems();
  const existing = current.find((v) => savedItemKey(v.item) === key);
  const nextEntry: VisitedRailEntry = {
    item,
    visits: (existing?.visits ?? 0) + 1,
    lastVisitedAt: Date.now(),
  };
  const rest = current.filter((v) => savedItemKey(v.item) !== key);
  // Keep highest-visit and most-recent entries within MAX_VISITS
  const combined = [nextEntry, ...rest].sort(
    (a, b) =>
      (b.visits >= 3 ? 1 : 0) - (a.visits >= 3 ? 1 : 0) ||
      b.lastVisitedAt - a.lastVisitedAt,
  );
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
    writeSavedRailItems(current.filter((item) => savedItemKey(item) !== key));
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
  writeSavedRailItems(
    readSavedRailItems().filter((item) => savedItemKey(item) !== key),
  );
}
