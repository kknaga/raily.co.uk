import type { CorridorTimeBar } from "./corridor-timeline";
import type {
  CorridorLiveTripsResult,
  LiveTripSnapshot,
} from "./queries/live-trips";

export const CORRIDOR_HISTORY_KEY_FIELD = "railyCorridorKey";
export const CORRIDOR_VIEW_STORAGE_KEY = "raily:corridor-view-snapshots:v1";
export const CORRIDOR_SNAPSHOT_MAX_AGE_MS = 12 * 60 * 60_000;
export const CORRIDOR_SNAPSHOT_MAX_ENTRIES = 6;
export const CORRIDOR_MEMORY_MAX_ENTRIES = 12;

const NEXT_INTERNAL_HISTORY_KEYS = new Set([
  "__NA",
  "_N",
  "__PRIVATE_NEXTJS_INTERNALS_TREE",
]);

export interface CorridorWindowCursor {
  date: string;
  hm: string;
  iso?: string;
}

export interface CorridorViewModel {
  corridor: CorridorLiveTripsResult;
  isNowMode: boolean;
  anchorTargetMs: number | null;
  extraEarlierTrips: LiveTripSnapshot[];
  earlierCursor: CorridorWindowCursor | null;
  extraLaterTrips: LiveTripSnapshot[];
  laterCursor: CorridorWindowCursor | null;
  selectedBarKey: string | null;
  selectedFallbackBar: CorridorTimeBar | null;
  visibleCount: number;
  showEarlier: boolean;
}

export interface CorridorViewSnapshot {
  key: string;
  corridorPair: string;
  urlDate: string | null;
  urlAt: string | null;
  savedAtMs: number;
  view: CorridorViewModel;
  chartScrollTop: number | null;
  windowScrollY: number;
  anchorTripId: string | null;
  anchorTripTop: number | null;
}

export interface CorridorSnapshotQuery {
  key: string | null;
  corridorPair: string;
  urlDate: string | null;
  urlAt: string | null;
  nowMs?: number;
}

export interface CorridorLatestSnapshotQuery {
  corridorPair: string;
  urlDate?: string | null;
  urlAt?: string | null;
  nowMs?: number;
  maxAgeMs?: number;
}

export interface CorridorSnapshotStore {
  save: (snapshot: CorridorViewSnapshot) => void;
  load: (query: CorridorSnapshotQuery) => CorridorViewSnapshot | null;
  loadLatestForCorridor: (
    query: CorridorLatestSnapshotQuery,
  ) => CorridorViewSnapshot | null;
  clearMemory: () => void;
}

/**
 * Copies own enumerable fields from `window.history.state` while omitting
 * Next.js internal keys (`__NA`, `_N`, `__PRIVATE_NEXTJS_INTERNALS_TREE`).
 * Next.js's patched `history.replaceState` re-attaches its own internal keys
 * and skips URL sync if `__NA` or `_N` is passed directly.
 */
export function stripNextHistoryKeys(state: unknown): Record<string, unknown> {
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    return {};
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(state as Record<string, unknown>)) {
    if (!NEXT_INTERNAL_HISTORY_KEYS.has(k)) {
      clean[k] = v;
    }
  }
  return clean;
}

export function replaceHistoryStatePreservingCustom(
  patch?: Record<string, unknown>,
  url?: string,
): void {
  if (typeof window === "undefined") return;
  try {
    const base = stripNextHistoryKeys(window.history.state);
    const nextState = patch ? { ...base, ...patch } : base;
    if (url === undefined) {
      // 2-arg call lets Next.js preserve internal state without dispatching a URL restore.
      window.history.replaceState(nextState, "");
    } else {
      window.history.replaceState(nextState, "", url);
    }
  } catch {
    // Ignore restricted history environments
  }
}

export function readCurrentHistoryCorridorKey(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const state = window.history.state;
    if (!state || typeof state !== "object" || Array.isArray(state)) {
      return null;
    }
    const raw = (state as Record<string, unknown>)[CORRIDOR_HISTORY_KEY_FIELD];
    return typeof raw === "string" && raw.trim().length > 0 ? raw : null;
  } catch {
    return null;
  }
}

export function ensureCurrentHistoryCorridorKey(): string {
  const existing = readCurrentHistoryCorridorKey();
  if (existing) return existing;
  const generated = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  replaceHistoryStatePreservingCustom({
    [CORRIDOR_HISTORY_KEY_FIELD]: generated,
  });
  return generated;
}

export function readUrlDateAndAt(): {
  urlDate: string | null;
  urlAt: string | null;
} {
  if (typeof window === "undefined") {
    return { urlDate: null, urlAt: null };
  }
  try {
    const sp = new URLSearchParams(window.location.search);
    const rawDate = sp.get("date")?.trim();
    const rawAt = sp.get("at")?.trim();
    return {
      urlDate: rawDate ? rawDate : null,
      urlAt: rawAt ? rawAt : null,
    };
  } catch {
    return { urlDate: null, urlAt: null };
  }
}

function isValidSnapshot(raw: unknown): raw is CorridorViewSnapshot {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const s = raw as Record<string, unknown>;
  if (typeof s.key !== "string" || s.key.trim().length === 0) return false;
  if (typeof s.corridorPair !== "string" || s.corridorPair.trim().length === 0) {
    return false;
  }
  if (typeof s.savedAtMs !== "number" || !Number.isFinite(s.savedAtMs)) {
    return false;
  }
  if (!s.view || typeof s.view !== "object" || Array.isArray(s.view)) {
    return false;
  }
  const view = s.view as Record<string, unknown>;
  if (
    !view.corridor ||
    typeof view.corridor !== "object" ||
    Array.isArray(view.corridor)
  ) {
    return false;
  }
  const corridor = view.corridor as Record<string, unknown>;
  if (
    !corridor.from ||
    typeof corridor.from !== "object" ||
    typeof (corridor.from as Record<string, unknown>).code !== "string"
  ) {
    return false;
  }
  if (!Array.isArray(corridor.trips)) return false;
  return true;
}

function isSnapshotFresh(snapshot: CorridorViewSnapshot, nowMs: number): boolean {
  return (
    Number.isFinite(snapshot.savedAtMs) &&
    nowMs - snapshot.savedAtMs <= CORRIDOR_SNAPSHOT_MAX_AGE_MS
  );
}

function readStorageEntries(storage: Storage): CorridorViewSnapshot[] {
  try {
    const raw = storage.getItem(CORRIDOR_VIEW_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidSnapshot);
  } catch {
    return [];
  }
}

function pruneStorageEntries(
  entries: CorridorViewSnapshot[],
  nowMs: number,
): CorridorViewSnapshot[] {
  const fresh = entries.filter((e) => isSnapshotFresh(e, nowMs));
  if (fresh.length <= CORRIDOR_SNAPSHOT_MAX_ENTRIES) return fresh;
  return fresh.slice(fresh.length - CORRIDOR_SNAPSHOT_MAX_ENTRIES);
}

function writeStorageEntries(
  storage: Storage,
  entries: CorridorViewSnapshot[],
): void {
  const list = [...entries];
  while (list.length > 0) {
    try {
      storage.setItem(CORRIDOR_VIEW_STORAGE_KEY, JSON.stringify(list));
      return;
    } catch {
      // Drop the oldest entry (e.g. QuotaExceededError) and retry
      list.shift();
    }
  }
  try {
    storage.removeItem(CORRIDOR_VIEW_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

function getBrowserSessionStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function createCorridorSnapshotStore(
  getStorage: () => Storage | null = getBrowserSessionStorage,
): CorridorSnapshotStore {
  const memory = new Map<string, CorridorViewSnapshot>();

  const touchMemory = (key: string, snapshot: CorridorViewSnapshot) => {
    memory.delete(key);
    memory.set(key, snapshot);
    while (memory.size > CORRIDOR_MEMORY_MAX_ENTRIES) {
      const oldest = memory.keys().next().value;
      if (oldest === undefined) break;
      memory.delete(oldest);
    }
  };

  return {
    save(snapshot: CorridorViewSnapshot): void {
      if (!isValidSnapshot(snapshot)) return;
      touchMemory(snapshot.key, snapshot);

      const storage = getStorage();
      if (!storage) return;
      try {
        const existing = readStorageEntries(storage).filter(
          (entry) => entry.key !== snapshot.key,
        );
        existing.push(snapshot);
        const pruned = pruneStorageEntries(existing, snapshot.savedAtMs);
        writeStorageEntries(storage, pruned);
      } catch {
        // Ignore private browsing / disabled storage failures
      }
    },

    load(query: CorridorSnapshotQuery): CorridorViewSnapshot | null {
      const { key, corridorPair, urlDate, urlAt, nowMs = Date.now() } = query;
      if (!key || key.trim().length === 0) return null;

      const memHit = memory.get(key);
      if (memHit) {
        if (!isSnapshotFresh(memHit, nowMs)) {
          memory.delete(key);
        } else if (
          isValidSnapshot(memHit) &&
          memHit.corridorPair === corridorPair &&
          memHit.urlDate === urlDate &&
          memHit.urlAt === urlAt
        ) {
          touchMemory(key, memHit);
          return memHit;
        } else {
          return null;
        }
      }

      const storage = getStorage();
      if (!storage) return null;
      const entries = readStorageEntries(storage);
      const hit = entries.find((entry) => entry.key === key);
      if (!hit) return null;
      if (!isSnapshotFresh(hit, nowMs)) return null;
      if (
        hit.corridorPair !== corridorPair ||
        hit.urlDate !== urlDate ||
        hit.urlAt !== urlAt
      ) {
        return null;
      }
      touchMemory(key, hit);
      return hit;
    },

    loadLatestForCorridor(query): CorridorViewSnapshot | null {
      const {
        corridorPair,
        urlDate,
        urlAt,
        nowMs = Date.now(),
        maxAgeMs = 30 * 60_000,
      } = query;
      const matches = (entry: CorridorViewSnapshot) =>
        isValidSnapshot(entry) &&
        isSnapshotFresh(entry, nowMs) &&
        nowMs - entry.savedAtMs <= maxAgeMs &&
        entry.corridorPair === corridorPair &&
        (urlDate === undefined || entry.urlDate === urlDate) &&
        (urlAt === undefined || entry.urlAt === urlAt);

      let best: CorridorViewSnapshot | null = null;
      for (const entry of memory.values()) {
        if (matches(entry) && (!best || entry.savedAtMs > best.savedAtMs)) {
          best = entry;
        }
      }
      if (best) return best;

      const storage = getStorage();
      if (!storage) return null;
      for (const entry of readStorageEntries(storage)) {
        if (matches(entry) && (!best || entry.savedAtMs > best.savedAtMs)) {
          best = entry;
        }
      }
      if (best) touchMemory(best.key, best);
      return best;
    },

    clearMemory(): void {
      memory.clear();
    },
  };
}

const defaultCorridorSnapshotStore = createCorridorSnapshotStore();

export function saveCorridorViewSnapshot(snapshot: CorridorViewSnapshot): void {
  defaultCorridorSnapshotStore.save(snapshot);
}

export function loadCorridorViewSnapshot(
  query: CorridorSnapshotQuery,
): CorridorViewSnapshot | null {
  return defaultCorridorSnapshotStore.load(query);
}

const CORRIDOR_RETURN_HANDOFF_KEY = "raily:corridor-tab-handoff:v1";

/**
 * Records a short-lived sibling-tab handoff when navigating from Route History
 * back to Live Trains on the same corridor so the user's in-session scroll and
 * loaded window survive tab-to-tab bounces without affecting fresh corridor opens.
 */
export function markCorridorReturnHandoff(corridorPair: string): void {
  const storage = getBrowserSessionStorage();
  if (!storage) return;
  try {
    storage.setItem(
      CORRIDOR_RETURN_HANDOFF_KEY,
      JSON.stringify({ corridorPair, atMs: Date.now() }),
    );
  } catch {
    // Ignore restricted sessionStorage
  }
}

export function peekCorridorReturnHandoff(
  corridorPair: string,
  nowMs = Date.now(),
): boolean {
  const storage = getBrowserSessionStorage();
  if (!storage) return false;
  try {
    const raw = storage.getItem(CORRIDOR_RETURN_HANDOFF_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { corridorPair?: string; atMs?: number };
    return (
      parsed.corridorPair === corridorPair &&
      typeof parsed.atMs === "number" &&
      nowMs - parsed.atMs <= 30_000
    );
  } catch {
    return false;
  }
}

export function clearCorridorReturnHandoff(): void {
  const storage = getBrowserSessionStorage();
  if (!storage) return;
  try {
    storage.removeItem(CORRIDOR_RETURN_HANDOFF_KEY);
  } catch {
    // Ignore restricted sessionStorage
  }
}

export function loadLatestCorridorViewSnapshot(
  query: CorridorLatestSnapshotQuery,
): CorridorViewSnapshot | null {
  return defaultCorridorSnapshotStore.loadLatestForCorridor(query);
}
