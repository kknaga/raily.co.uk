"use client";

import { useEffect, useState } from "react";
import { Bookmark } from "lucide-react";
import {
  isRailItemSaved,
  SAVED_CHANGE_EVENT,
  toggleSavedRailItem,
  type SavedRailItem,
} from "@/lib/saved-rail";

export function PinButton({ item }: { item: SavedRailItem }) {
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const sync = () => setSaved(isRailItemSaved(item));
    sync();
    window.addEventListener(SAVED_CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SAVED_CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [item]);

  return (
    <button
      type="button"
      aria-pressed={saved}
      onClick={() => setSaved(toggleSavedRailItem(item))}
      className={`inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-8 ${
        saved
          ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)] text-[var(--rail-blue)]"
          : "border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
      }`}
    >
      <Bookmark
        className={`h-3.5 w-3.5 ${saved ? "fill-current" : ""}`}
        aria-hidden="true"
      />
      <span>{saved ? "Pinned" : "Pin"}</span>
    </button>
  );
}
