"use client";

import { useSyncExternalStore } from "react";
import { Pin } from "lucide-react";
import {
  getClientSavedStateSnapshot,
  getServerSavedStateSnapshot,
  savedTripKey,
  subscribeSavedStore,
  toggleSavedTrip,
  type SavedTrip,
} from "@/lib/saved-rail";

export function SaveTripButton({
  trip,
  tripKey,
  compact = false,
  shortLabel = false,
  label,
}: {
  trip: Omit<SavedTrip, "id" | "savedAt">;
  tripKey?: string;
  compact?: boolean;
  shortLabel?: boolean;
  label?: string;
}) {
  const store = useSyncExternalStore(
    subscribeSavedStore,
    getClientSavedStateSnapshot,
    getServerSavedStateSnapshot,
  );
  const targetKey = savedTripKey(trip);
  const pinned =
    store.mounted &&
    store.trips.some((t) => {
      const candidateKey = savedTripKey(t);
      return (
        candidateKey === targetKey ||
        Boolean(tripKey && candidateKey === tripKey)
      );
    });

  const unpinnedText = label ?? (shortLabel ? "Pin" : `Pin ${trip.depTimeHm}`);
  const textLabel = pinned ? "Pinned" : unpinnedText;

  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={
        pinned
          ? `Pinned ${trip.depTimeHm} ${trip.fromName} to ${trip.toName} service, click to unpin`
          : `${unpinnedText} ${trip.fromName} to ${trip.toName} service`
      }
      title={pinned ? "Pinned to route and home" : "Pin service to route and home"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleSavedTrip({ ...trip, tripKey });
      }}
      className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[3px] border text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] ${
        compact ? "min-h-9 px-2.5 sm:min-h-8" : "min-h-9 px-3 sm:min-h-8"
      } ${
        pinned
          ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--train-border)]"
      }`}
    >
      <Pin
        className={`h-3.5 w-3.5 shrink-0 ${pinned ? "fill-current" : ""}`}
        aria-hidden="true"
      />
      <span>{textLabel}</span>
    </button>
  );
}

export const PinServiceButton = SaveTripButton;
