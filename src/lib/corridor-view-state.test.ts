import assert from "node:assert/strict";
import test from "node:test";
import {
  CORRIDOR_MEMORY_MAX_ENTRIES,
  CORRIDOR_SNAPSHOT_MAX_AGE_MS,
  CORRIDOR_SNAPSHOT_MAX_ENTRIES,
  CORRIDOR_VIEW_STORAGE_KEY,
  createCorridorSnapshotStore,
  stripNextHistoryKeys,
  type CorridorViewSnapshot,
} from "./corridor-view-state";

function makeMemoryStorage(opts?: {
  maxBytes?: number;
  throwOnSet?: boolean;
}): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      if (opts?.throwOnSet) {
        throw new Error("Storage disabled");
      }
      if (opts?.maxBytes != null && value.length > opts.maxBytes) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      data.set(key, value);
    },
  };
}

function makeSnapshot(
  overrides: Partial<CorridorViewSnapshot> = {},
): CorridorViewSnapshot {
  const key = overrides.key ?? "c_1";
  return {
    key,
    corridorPair: overrides.corridorPair ?? "PAD:RDG",
    urlDate: "urlDate" in overrides ? overrides.urlDate! : null,
    urlAt: "urlAt" in overrides ? overrides.urlAt! : null,
    savedAtMs: overrides.savedAtMs ?? 1_700_000_000_000,
    chartScrollTop:
      "chartScrollTop" in overrides ? overrides.chartScrollTop! : 140,
    windowScrollY: overrides.windowScrollY ?? 520,
    anchorTripId:
      "anchorTripId" in overrides ? overrides.anchorTripId! : "2026-12-23|PAD|RDG|U1|17:00",
    anchorTripTop: "anchorTripTop" in overrides ? overrides.anchorTripTop! : 64,
    view: overrides.view ?? {
      corridor: {
        from: { code: "PAD", tiploc: "PADTON", name: "London Paddington", crs: "PAD" },
        to: { code: "RDG", tiploc: "RDNGSTN", name: "Reading", crs: "RDG" },
        date: "2026-12-23",
        todayUk: "2026-12-23",
        atTime: "17:00",
        nowIso: "2026-12-23T17:00:00.000Z",
        isNowMode: true,
        trips: [],
        hash: "h1",
        windowMode: "block",
        blockAnchor: "center",
        windowStartIso: "2026-12-23T16:30:00.000Z",
        windowEndIso: "2026-12-23T18:30:00.000Z",
        windowStartDate: "2026-12-23",
        windowStartHm: "16:30",
        windowEndDate: "2026-12-23",
        windowEndHm: "18:30",
      },
      isNowMode: true,
      anchorTargetMs: Date.parse("2026-12-23T17:00:00.000Z"),
      extraEarlierTrips: [],
      earlierCursor: null,
      extraLaterTrips: [],
      laterCursor: null,
      selectedBarKey: null,
      selectedFallbackBar: null,
      visibleCount: 12,
      showEarlier: false,
    },
  };
}

test("stripNextHistoryKeys removes Next.js internals while preserving custom fields", () => {
  assert.deepEqual(stripNextHistoryKeys(null), {});
  assert.deepEqual(stripNextHistoryKeys("bad"), {});
  assert.deepEqual(stripNextHistoryKeys([1, 2]), {});
  assert.deepEqual(
    stripNextHistoryKeys({
      __NA: true,
      _N: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: [] },
      railyCorridorKey: "c_abc",
      otherCustom: 42,
    }),
    {
      railyCorridorKey: "c_abc",
      otherCustom: 42,
    },
  );
});

test("snapshot store round-trips via memory (referential) and sessionStorage fallback", () => {
  const storage = makeMemoryStorage();
  const store = createCorridorSnapshotStore(() => storage);
  const snap = makeSnapshot({ key: "c_a", savedAtMs: 1000 });

  store.save(snap);

  const memLoaded = store.load({
    key: "c_a",
    corridorPair: "PAD:RDG",
    urlDate: null,
    urlAt: null,
    nowMs: 2000,
  });
  assert.equal(memLoaded, snap);

  // Simulate full document reload / fresh memory
  store.clearMemory();
  const storageLoaded = store.load({
    key: "c_a",
    corridorPair: "PAD:RDG",
    urlDate: null,
    urlAt: null,
    nowMs: 2000,
  });
  assert.deepEqual(storageLoaded, snap);
  assert.notEqual(storageLoaded, snap);

  // Subsequent load returns cached reference from memory
  const cachedAgain = store.load({
    key: "c_a",
    corridorPair: "PAD:RDG",
    urlDate: null,
    urlAt: null,
    nowMs: 2000,
  });
  assert.equal(cachedAgain, storageLoaded);
});

test("snapshot store rejects mismatched corridorPair, urlDate, urlAt, and expired entries", () => {
  const storage = makeMemoryStorage();
  const store = createCorridorSnapshotStore(() => storage);
  const baseTime = 1_700_000_000_000;
  store.save(
    makeSnapshot({
      key: "c_match",
      corridorPair: "PAD:RDG",
      urlDate: "2026-12-23",
      urlAt: "17:15",
      savedAtMs: baseTime,
    }),
  );

  // Wrong corridor
  assert.equal(
    store.load({
      key: "c_match",
      corridorPair: "RDG:PAD",
      urlDate: "2026-12-23",
      urlAt: "17:15",
      nowMs: baseTime + 1000,
    }),
    null,
  );
  // Wrong date
  assert.equal(
    store.load({
      key: "c_match",
      corridorPair: "PAD:RDG",
      urlDate: "2026-12-24",
      urlAt: "17:15",
      nowMs: baseTime + 1000,
    }),
    null,
  );
  // Wrong time
  assert.equal(
    store.load({
      key: "c_match",
      corridorPair: "PAD:RDG",
      urlDate: "2026-12-23",
      urlAt: "18:00",
      nowMs: baseTime + 1000,
    }),
    null,
  );
  // Expired in memory and storage
  assert.equal(
    store.load({
      key: "c_match",
      corridorPair: "PAD:RDG",
      urlDate: "2026-12-23",
      urlAt: "17:15",
      nowMs: baseTime + CORRIDOR_SNAPSHOT_MAX_AGE_MS + 1,
    }),
    null,
  );
});

test("snapshot store enforces LRU caps in both sessionStorage and memory", () => {
  const storage = makeMemoryStorage();
  const store = createCorridorSnapshotStore(() => storage);
  const baseTime = 1_700_000_000_000;

  for (let i = 0; i < CORRIDOR_MEMORY_MAX_ENTRIES + 2; i++) {
    store.save(makeSnapshot({ key: `c_${i}`, savedAtMs: baseTime + i }));
  }

  // sessionStorage keeps only the newest CORRIDOR_SNAPSHOT_MAX_ENTRIES entries
  const persisted = JSON.parse(
    storage.getItem(CORRIDOR_VIEW_STORAGE_KEY) ?? "[]",
  ) as CorridorViewSnapshot[];
  assert.equal(persisted.length, CORRIDOR_SNAPSHOT_MAX_ENTRIES);
  assert.equal(persisted[0].key, `c_${CORRIDOR_MEMORY_MAX_ENTRIES + 2 - CORRIDOR_SNAPSHOT_MAX_ENTRIES}`);
  assert.equal(persisted[persisted.length - 1].key, `c_${CORRIDOR_MEMORY_MAX_ENTRIES + 1}`);

  // Oldest memory entries were evicted
  assert.equal(
    store.load({
      key: "c_0",
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: baseTime + 100,
    }),
    null,
  );
  // Newer memory entry not in sessionStorage still loads from memory
  const midKey = `c_${CORRIDOR_MEMORY_MAX_ENTRIES - CORRIDOR_SNAPSHOT_MAX_ENTRIES}`;
  assert.ok(
    store.load({
      key: midKey,
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: baseTime + 100,
    }),
  );
});

test("snapshot store handles QuotaExceededError by dropping oldest entries and survives corrupt JSON / disabled storage", () => {
  const first = makeSnapshot({ key: "c_old", savedAtMs: 1000 });
  const second = makeSnapshot({ key: "c_new", savedAtMs: 2000 });
  const singleSize = JSON.stringify([second]).length;

  // Fits one entry, rejects two entries
  const tightStorage = makeMemoryStorage({ maxBytes: singleSize + 10 });
  const store = createCorridorSnapshotStore(() => tightStorage);
  store.save(first);
  store.save(second);

  store.clearMemory();
  assert.equal(
    store.load({
      key: "c_old",
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: 3000,
    }),
    null,
  );
  assert.ok(
    store.load({
      key: "c_new",
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: 3000,
    }),
  );

  // Corrupt JSON in sessionStorage recovers gracefully
  tightStorage.setItem(CORRIDOR_VIEW_STORAGE_KEY, "{not-valid-json");
  store.clearMemory();
  assert.equal(
    store.load({
      key: "c_new",
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: 3000,
    }),
    null,
  );
  // Saving overwrites corrupt value cleanly
  store.save(second);
  store.clearMemory();
  assert.ok(
    store.load({
      key: "c_new",
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: 3000,
    }),
  );

  // Disabled storage never throws
  const disabledStore = createCorridorSnapshotStore(() =>
    makeMemoryStorage({ throwOnSet: true }),
  );
  assert.doesNotThrow(() => disabledStore.save(first));
  assert.equal(
    disabledStore.load({
      key: "c_old",
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: 3000,
    }),
    first,
  );
});

test("snapshot store loadLatestForCorridor returns newest matching in-session snapshot", () => {
  const storage = makeMemoryStorage();
  const store = createCorridorSnapshotStore(() => storage);
  const older = makeSnapshot({
    key: "c_1",
    corridorPair: "PAD:RDG",
    savedAtMs: 100_000,
  });
  const newer = makeSnapshot({
    key: "c_2",
    corridorPair: "PAD:RDG",
    savedAtMs: 200_000,
  });
  const other = makeSnapshot({
    key: "c_3",
    corridorPair: "RDG:PAD",
    savedAtMs: 300_000,
  });
  store.save(older);
  store.save(newer);
  store.save(other);

  assert.equal(
    store.loadLatestForCorridor({
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: 250_000,
    })?.key,
    "c_2",
  );
  // Respects maxAgeMs
  assert.equal(
    store.loadLatestForCorridor({
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: 200_000 + 31 * 60_000,
      maxAgeMs: 30 * 60_000,
    }),
    null,
  );
  // Falls back to sessionStorage when memory is cleared
  store.clearMemory();
  assert.equal(
    store.loadLatestForCorridor({
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: 250_000,
    })?.key,
    "c_2",
  );

  // Omitting urlDate/urlAt restores a custom-time snapshot on sibling-tab return handoff
  const customTime = makeSnapshot({
    key: "c_custom",
    corridorPair: "PAD:RDG",
    urlDate: "2026-12-24",
    urlAt: "08:15",
    savedAtMs: 260_000,
  });
  store.save(customTime);
  assert.equal(
    store.loadLatestForCorridor({
      corridorPair: "PAD:RDG",
      nowMs: 270_000,
    })?.key,
    "c_custom",
  );
  // Explicitly requesting null urlDate/urlAt still respects exact match
  assert.equal(
    store.loadLatestForCorridor({
      corridorPair: "PAD:RDG",
      urlDate: null,
      urlAt: null,
      nowMs: 270_000,
    })?.key,
    "c_2",
  );
});
