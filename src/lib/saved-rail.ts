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

const STORAGE_KEY_V2 = "raily:saved:v2";
const STORAGE_KEY_V1 = "raily:saved:v1";
const MAX_ITEMS = 8;
export const COMMUTE_COOKIE_NAME = "raily_commute";
export const SAVED_CHANGE_EVENT = "raily:saved-change";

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
  // Promote first journey to default automatically
  let promoted = false;
  return items.map((item) => {
    if (item.kind === "journey" && !promoted) {
      promoted = true;
      return { ...item, isDefault: true };
    }
    return item;
  });
}

function syncCommuteCookie(items: SavedRailItem[]): void {
  if (typeof document === "undefined") return;
  try {
    const def =
      items.find(
        (i): i is SavedJourneyItem => i.kind === "journey" && Boolean(i.isDefault),
      ) ?? items.find((i): i is SavedJourneyItem => i.kind === "journey");

    if (def) {
      const val = encodeURIComponent(
        `${def.fromCode.toUpperCase()}:${def.toCode.toUpperCase()}`,
      );
      document.cookie = `${COMMUTE_COOKIE_NAME}=${val}; path=/; max-age=31536000; SameSite=Lax`;
    } else {
      document.cookie = `${COMMUTE_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
    }
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

export function parseCommuteCookie(
  raw: string | undefined | null,
): { fromCode: string; toCode: string } | null {
  if (!raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const parts = decoded.split(":");
  if (parts.length !== 2) return null;
  const fromCode = parts[0]?.trim().toUpperCase();
  const toCode = parts[1]?.trim().toUpperCase();
  if (!fromCode || !toCode || fromCode === toCode) return null;
  return { fromCode, toCode };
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
        syncCommuteCookie(migrated);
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
    syncCommuteCookie(normalized);
    window.dispatchEvent(new Event(SAVED_CHANGE_EVENT));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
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
