"use client";

import { useEffect, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";
import { getMutedCapacityStyle } from "./TrainSilhouette";

/**
 * Compact help popover explaining live indicators, capacity bands, and train direction.
 */
export function CrowdingLegendPopover() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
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
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="How crowding is measured"
        title="How crowding is measured"
        className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
      >
        <HelpCircle className="h-4 w-4" aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Crowding guide"
          className="absolute right-0 top-full z-40 mt-2 w-72 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] p-3.5 text-xs text-[var(--text-primary)] shadow-lg"
        >
          <p className="font-semibold">Reading the numbers</p>
          <ul className="mt-2 space-y-2 text-[var(--text-muted)]">
            <li className="flex items-start gap-2">
              <span
                className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--live-ink)]"
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--live-ink)]">
                  Live
                </strong>{" "}
                — solid colour bars show real-time carriage or whole-train
                sensors and live train location, updated automatically while you
                watch.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[1px]"
                style={getMutedCapacityStyle(40, 2)}
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--text-primary)]">
                  Historical
                </strong>{" "}
                — muted striped bars show typical crowding for this day and time
                of year.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[1px]"
                style={getMutedCapacityStyle(60, 2)}
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--text-primary)]">
                  Completed
                </strong>{" "}
                — muted striped bars show the maximum capacity reached during
                the journey.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[1px]"
                style={{ backgroundColor: "var(--crowd-quiet)" }}
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--text-primary)]">
                  Capacity %
                </strong>{" "}
                — &lt;50% seats free, 50–74% moderate, 75–89% busy, 90%+ very
                crowded.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 shrink-0 font-mono text-[10px] font-semibold text-[var(--text-primary)]">
                ←
              </span>
              <span>
                Front leads in the direction of travel. Historical carriage
                charts live on each specific trip&apos;s page.
              </span>
            </li>
          </ul>
        </div>
      ) : null}
    </div>
  );
}
