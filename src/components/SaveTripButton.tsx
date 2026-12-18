"use client";

import { useEffect, useState } from "react";
import { Bookmark } from "lucide-react";
import {
  isTripSaved,
  SAVED_CHANGE_EVENT,
  toggleSavedTrip,
  type SavedTrip,
} from "@/lib/saved-rail";

export function SaveTripButton({
  trip,
  compact = false,
  label,
}: {
  trip: Omit<SavedTrip, "id" | "savedAt">;
  compact?: boolean;
  label?: string;
}) {
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const sync = () => setSaved(isTripSaved(trip));
    sync();
    window.addEventListener(SAVED_CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SAVED_CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [trip]);

  const textLabel = label ?? (saved ? "Saved" : `Save ${trip.depTimeHm}`);

  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={
        saved
          ? `Remove ${trip.depTimeHm} ${trip.fromName} to ${trip.toName} from saved trips`
          : `Save ${trip.depTimeHm} ${trip.fromName} to ${trip.toName} for live updates`
      }
      title={saved ? "Saved on home" : "Save trip to home"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setSaved(toggleSavedTrip(trip));
      }}
      className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[3px] border text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] ${
        compact ? "h-8 px-2.5" : "min-h-9 px-3 sm:min-h-8"
      } ${
        saved
          ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--train-border)]"
      }`}
    >
      <Bookmark
        className={`h-3.5 w-3.5 shrink-0 ${saved ? "fill-current" : ""}`}
        aria-hidden="true"
      />
      <span>{textLabel}</span>
    </button>
  );
}
