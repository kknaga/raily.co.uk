"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import {
  readSavedRailItems,
  removeSavedRailItem,
  SAVED_CHANGE_EVENT,
  type SavedRailItem,
} from "@/lib/saved-rail";

export function SavedRailBar() {
  const [items, setItems] = useState<SavedRailItem[]>([]);

  useEffect(() => {
    const sync = () => setItems(readSavedRailItems());
    sync();
    window.addEventListener(SAVED_CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SAVED_CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="font-medium text-[var(--text-muted)]">Saved:</span>
      {items.map((item) => {
        const key =
          item.kind === "station"
            ? `s:${item.code}`
            : `j:${item.fromCode}:${item.toCode}`;
        const href =
          item.kind === "station"
            ? `/station/${encodeURIComponent(item.code)}`
            : `/journey?from=${encodeURIComponent(item.fromCode)}&to=${encodeURIComponent(item.toCode)}`;
        const label =
          item.kind === "station"
            ? `${item.name} (${item.code})`
            : `${item.fromName} → ${item.toName}`;

        return (
          <span
            key={key}
            className="inline-flex items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          >
            <Link
              href={href}
              className="px-2.5 py-1 font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)]"
            >
              {label}
            </Link>
            <button
              type="button"
              onClick={() => removeSavedRailItem(item)}
              aria-label={`Remove ${label}`}
              className="inline-flex h-6 w-6 items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        );
      })}
    </div>
  );
}
