"use client";

import { useEffect, useId, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";
import {
  CROWDING_RAMP_GRADIENT,
  getCancelledHatchStyle,
  getPastCapacityStyle,
  getTypicalCapacityStyle,
} from "@/lib/crowding-color";

/**
 * Compact help popover explaining live indicators, capacity bands, and train direction.
 */
export function CrowdingLegendPopover() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="How crowding is measured"
        title="How crowding is measured"
        className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:h-8 sm:w-8"
      >
        <HelpCircle className="h-4 w-4" aria-hidden="true" />
      </button>

      {open ? (
        <div
          id={panelId}
          className="absolute right-0 top-full z-40 mt-2 w-72 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] p-3.5 text-xs text-[var(--text-primary)] shadow-lg"
        >
          <p className="font-semibold">Reading the numbers</p>
          <ul className="mt-2 space-y-2 text-[var(--text-muted)]">
            <li className="flex items-start gap-2">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[1px]"
                style={{
                  backgroundColor: "var(--crowd-quiet)",
                  forcedColorAdjust: "none",
                }}
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--live-ink)]">
                  Live
                </strong>{" "}
                — solid vivid bars with a green dot show real-time sensors.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[1px] border"
                style={getTypicalCapacityStyle(40, 2, true)}
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--text-primary)]">
                  Estimate (~%)
                </strong>{" "}
                — hatched bars show estimated crowding from past runs, adjusted
                by live crowding when the train is running.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[1px]"
                style={getPastCapacityStyle(60)}
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--text-primary)]">
                  Ran today
                </strong>{" "}
                — solid muted bars show the peak reached on completed runs.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[1px]"
                style={getPastCapacityStyle(40)}
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--text-primary)]">
                  Whole train
                </strong>{" "}
                — single unbroken bar when per-carriage data isn&apos;t reported.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[1px] border border-[var(--crowd-nodata-border)] bg-[var(--crowd-nodata-bg)]"
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--text-primary)]">
                  No data (—)
                </strong>{" "}
                — operator doesn&apos;t report crowding on this service.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                className="mt-1.5 h-[5px] w-2.5 shrink-0 rounded-[1px] border border-[var(--signal-crimson)]"
                style={getCancelledHatchStyle(1.5)}
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--signal-crimson)]">
                  Cancelled
                </strong>{" "}
                — service cancelled.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                className="mt-1.5 inline-flex shrink-0 items-center gap-1"
                aria-hidden="true"
              >
                <span
                  className="h-2 w-7 rounded-full"
                  style={{
                    backgroundImage: CROWDING_RAMP_GRADIENT,
                    forcedColorAdjust: "none",
                  }}
                />
                <span
                  className="h-2 w-2 rounded-[1px] ring-1 ring-inset ring-[var(--train-ink)]/75"
                  style={{
                    backgroundColor: "var(--crowd-crush)",
                    forcedColorAdjust: "none",
                  }}
                />
              </span>
              <span>
                0% quiet → 99% squeeze ·{" "}
                <strong className="font-semibold text-[var(--crowd-crush)]">
                  100%
                </strong>{" "}
                crush load.
              </span>
            </li>
          </ul>
        </div>
      ) : null}
    </div>
  );
}
