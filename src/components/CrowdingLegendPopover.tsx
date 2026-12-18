"use client";

import { useEffect, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";

/**
 * Compact monochrome help popover replacing always-on UI prose.
 * Explains capacity %, live vs. expected semantics, and train direction.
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
                — weighed in real time by carriage sensors.{" "}
                <strong className="font-medium text-[var(--text-primary)]">
                  Expected
                </strong>{" "}
                adjusts historical averages using the train&apos;s latest upstream live reading.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[1px] border border-[var(--train-border)] bg-[var(--train-ink)]"
                aria-hidden="true"
              />
              <span>
                <strong className="font-medium text-[var(--text-primary)]">
                  Fill %
                </strong>{" "}
                — share of total capacity (0–50% usually seats free, 60–80% busy/standing, 85%+ very crowded).
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 shrink-0 font-mono text-[10px] font-semibold text-[var(--text-primary)]">
                ←
              </span>
              <span>
                Carriage 1 / Front leads toward the direction of travel; dashed horizontal marks show the usual average.
              </span>
            </li>
          </ul>
        </div>
      ) : null}
    </div>
  );
}
