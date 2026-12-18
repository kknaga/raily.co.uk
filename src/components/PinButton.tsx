"use client";

import { useEffect, useState } from "react";
import { Star } from "lucide-react";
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
      aria-label={saved ? "Remove from saved lines" : "Save to home"}
      title={saved ? "Saved" : "Save"}
      onClick={() => setSaved(toggleSavedRailItem(item))}
      className="inline-flex h-10 w-10 items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:h-8 sm:w-8"
    >
      <Star
        className={`h-4 w-4 ${saved ? "fill-current text-[var(--text-primary)]" : ""}`}
        aria-hidden="true"
      />
    </button>
  );
}
