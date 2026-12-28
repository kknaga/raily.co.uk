"use client";

import { useSyncExternalStore } from "react";
import { Star } from "lucide-react";
import { trackEvent } from "@/lib/analytics";
import {
  getClientSavedStateSnapshot,
  getServerSavedStateSnapshot,
  savedItemKey,
  subscribeSavedStore,
  toggleSavedRailItem,
  type SavedRailItem,
} from "@/lib/saved-rail";

export function PinButton({
  item,
  showLabel = false,
  size = "md",
  onToggle,
}: {
  item: SavedRailItem;
  showLabel?: boolean;
  size?: "sm" | "md";
  onToggle?: (saved: boolean) => void;
}) {
  const store = useSyncExternalStore(
    subscribeSavedStore,
    getClientSavedStateSnapshot,
    getServerSavedStateSnapshot,
  );
  const itemKey = savedItemKey(item);
  const saved =
    store.mounted && store.saved.some((s) => savedItemKey(s) === itemKey);

  const itemLabel =
    item.kind === "station"
      ? item.name
      : `${item.fromName} to ${item.toName}`;
  const kindWord = item.kind === "station" ? "station" : "route";
  const textLabel = saved ? "Saved" : "Save";

  const sizeClass =
    size === "sm"
      ? showLabel
        ? "h-7 gap-1 px-2 text-[11px] font-medium"
        : "h-7 w-7"
      : showLabel
        ? "min-h-10 gap-1.5 px-3 text-xs font-medium sm:min-h-8"
        : "h-10 w-10 sm:h-8 sm:w-8";

  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={
        showLabel
          ? `${textLabel} ${itemLabel} ${kindWord}`
          : saved
            ? `Remove ${itemLabel} ${kindWord} from saved`
            : `Save ${itemLabel} ${kindWord} to home`
      }
      title={saved ? `Saved ${kindWord}` : `Save ${kindWord} to home`}
      onClick={() => {
        const nextSaved = toggleSavedRailItem(item);
        trackEvent("route_save", { kind: item.kind, saved: nextSaved });
        onToggle?.(nextSaved);
      }}
      className={`inline-flex cursor-pointer items-center justify-center rounded-[3px] border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] ${sizeClass} ${
        saved
          ? "border-[var(--train-ink)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
      }`}
    >
      <Star
        className={`${size === "sm" ? "h-3 w-3" : "h-4 w-4"} shrink-0 ${
          saved ? "fill-current text-[var(--text-primary)]" : ""
        }`}
        aria-hidden="true"
      />
      {showLabel ? <span>{textLabel}</span> : null}
    </button>
  );
}
