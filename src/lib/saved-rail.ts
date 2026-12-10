export type SavedRailItem =
  | { kind: "station"; code: string; name: string }
  | {
      kind: "journey";
      fromCode: string;
      fromName: string;
      toCode: string;
      toName: string;
    };

const STORAGE_KEY = "raily:saved:v1";
const MAX_ITEMS = 6;
export const SAVED_CHANGE_EVENT = "raily:saved-change";

function itemKey(item: SavedRailItem): string {
  return item.kind === "station"
    ? `s:${item.code.toUpperCase()}`
    : `j:${item.fromCode.toUpperCase()}:${item.toCode.toUpperCase()}`;
}

export function readSavedRailItems(): SavedRailItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is SavedRailItem =>
        typeof x === "object" &&
        x !== null &&
        ((x.kind === "station" &&
          typeof x.code === "string" &&
          typeof x.name === "string") ||
          (x.kind === "journey" &&
            typeof x.fromCode === "string" &&
            typeof x.fromName === "string" &&
            typeof x.toCode === "string" &&
            typeof x.toName === "string")),
    );
  } catch {
    return [];
  }
}

function writeSavedRailItems(items: SavedRailItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
    window.dispatchEvent(new Event(SAVED_CHANGE_EVENT));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function isRailItemSaved(target: SavedRailItem): boolean {
  const key = itemKey(target);
  return readSavedRailItems().some((item) => itemKey(item) === key);
}

export function toggleSavedRailItem(target: SavedRailItem): boolean {
  const current = readSavedRailItems();
  const key = itemKey(target);
  const exists = current.some((item) => itemKey(item) === key);
  if (exists) {
    writeSavedRailItems(current.filter((item) => itemKey(item) !== key));
    return false;
  }
  const next = [target, ...current.filter((item) => itemKey(item) !== key)].slice(
    0,
    MAX_ITEMS,
  );
  writeSavedRailItems(next);
  return true;
}

export function removeSavedRailItem(target: SavedRailItem): void {
  const key = itemKey(target);
  writeSavedRailItems(
    readSavedRailItems().filter((item) => itemKey(item) !== key),
  );
}
