"use client";

import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
} from "react";
import { Pin } from "lucide-react";
import { trackEvent } from "@/lib/analytics";
import { ensurePinPopoverSupport } from "@/lib/pin-popover-support";
import {
  formatPinServiceTooltip,
  getClientSavedStateSnapshot,
  getServerSavedStateSnapshot,
  savedTripKey,
  subscribeSavedStore,
  toggleSavedTrip,
  type SavedTrip,
} from "@/lib/saved-rail";

interface PopoverToggleEvent extends Event {
  newState?: string;
}

const VIEWPORT_GAP = 8;
const ANCHOR_GAP = 6;

export function SaveTripButton({
  trip,
  tripKey,
  compact = false,
}: {
  trip: Omit<SavedTrip, "id" | "savedAt">;
  tripKey?: string;
  compact?: boolean;
}) {
  const store = useSyncExternalStore(
    subscribeSavedStore,
    getClientSavedStateSnapshot,
    getServerSavedStateSnapshot,
  );
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLSpanElement>(null);
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const tooltipId = `pin-tip-${safeId}`;
  const anchorName = `--pin-anchor-${safeId}`;

  useEffect(() => {
    ensurePinPopoverSupport();
  }, []);

  useEffect(() => {
    const popover = popoverRef.current;
    const button = buttonRef.current;
    if (!popover || !button) return;

    const supportsAnchorPosition =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("position-area: block-start");
    if (supportsAnchorPosition) return;

    let positioningAttached = false;

    const clearPosition = () => {
      popover.style.top = "";
      popover.style.left = "";
      popover.style.inset = "";
      popover.style.margin = "";
      popover.style.position = "";
    };

    const updatePosition = () => {
      const anchorRect = button.getBoundingClientRect();
      const tipRect = popover.getBoundingClientRect();
      const maxTop = Math.max(
        VIEWPORT_GAP,
        window.innerHeight - tipRect.height - VIEWPORT_GAP,
      );
      const maxLeft = Math.max(
        VIEWPORT_GAP,
        window.innerWidth - tipRect.width - VIEWPORT_GAP,
      );

      let top = anchorRect.top - tipRect.height - ANCHOR_GAP;
      if (top < VIEWPORT_GAP) {
        top = anchorRect.bottom + ANCHOR_GAP;
      }
      top = Math.min(Math.max(VIEWPORT_GAP, top), maxTop);

      let left = anchorRect.right - tipRect.width;
      if (left < VIEWPORT_GAP) {
        left = anchorRect.left;
      }
      left = Math.min(Math.max(VIEWPORT_GAP, left), maxLeft);

      popover.style.inset = "auto";
      popover.style.margin = "0";
      popover.style.position = "fixed";
      popover.style.top = `${Math.round(top)}px`;
      popover.style.left = `${Math.round(left)}px`;
    };

    const detachPositionListeners = () => {
      if (!positioningAttached) return;
      positioningAttached = false;
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };

    const onToggle = (event: Event) => {
      const toggleEvent = event as PopoverToggleEvent;
      if (toggleEvent.newState === "open") {
        updatePosition();
        if (!positioningAttached) {
          positioningAttached = true;
          window.addEventListener("scroll", updatePosition, {
            capture: true,
            passive: true,
          });
          window.addEventListener("resize", updatePosition, { passive: true });
        }
      } else {
        detachPositionListeners();
        clearPosition();
      }
    };

    popover.addEventListener("toggle", onToggle);
    return () => {
      popover.removeEventListener("toggle", onToggle);
      detachPositionListeners();
      clearPosition();
    };
  }, []);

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

  const tooltip = formatPinServiceTooltip(trip, pinned);
  const anchorStyle = { "--pin-anchor": anchorName } as CSSProperties;

  return (
    <span className="inline-flex items-center">
      <button
        ref={buttonRef}
        type="button"
        aria-pressed={pinned}
        aria-labelledby={tooltipId}
        {...({
          interestfor: tooltipId,
        } as unknown as ButtonHTMLAttributes<HTMLButtonElement>)}
        style={anchorStyle}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const nextPinned = toggleSavedTrip({ ...trip, tripKey });
          trackEvent("trip_pin", { toc: trip.tocCode, pinned: nextPinned });
        }}
        className={`raily-pin-trigger inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[3px] border-0 bg-transparent transition-[color,opacity] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] forced-colors:opacity-100 ${
          compact ? "h-8 w-8 sm:h-7 sm:w-7" : "h-9 w-9 sm:h-8 sm:w-8"
        } ${
          pinned
            ? "text-[var(--text-primary)] opacity-90 hover:opacity-100 focus-visible:opacity-100"
            : "text-[var(--text-muted)] opacity-60 hover:text-[var(--text-primary)] hover:opacity-100 focus-visible:text-[var(--text-primary)] focus-visible:opacity-100"
        }`}
      >
        <Pin
          className={`h-4 w-4 shrink-0 ${pinned ? "fill-current" : "fill-none"}`}
          strokeWidth={pinned ? 1.85 : 1.7}
          aria-hidden="true"
        />
      </button>
      <span
        ref={popoverRef}
        id={tooltipId}
        role="tooltip"
        {...({ popover: "hint" } as unknown as HTMLAttributes<HTMLSpanElement>)}
        style={anchorStyle}
        className="raily-pin-popover"
      >
        <span className="block text-xs font-medium text-[var(--text-primary)]">
          {tooltip.action}{" "}
          <span className="font-mono tabular-nums">{tooltip.depTimeHm}</span>
          {tooltip.operatorShortName ? ` ${tooltip.operatorShortName}` : ""}
          {" service"}
          {tooltip.continuingToName ? ` (to ${tooltip.continuingToName})` : ""}
        </span>
        <span className="sr-only">. </span>
        <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
          {tooltip.targetPrefix}{" "}
          <span className="text-[var(--text-primary)]">
            {tooltip.routeLabel}
          </span>{" "}
          {tooltip.targetSuffix}
        </span>
      </span>
    </span>
  );
}

export const PinServiceButton = SaveTripButton;
